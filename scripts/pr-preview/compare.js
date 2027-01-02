import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { factKeyDisplay } from '../../lib/extensions-projection-ids.js';
import { computeReady, loadProject } from '../../lib/index.js';

/** @import { Project } from '../../lib/project.js' */
/** @typedef {{ file:string, line?:number|undefined }} Location */
/** @typedef {{ title:string, state:string, at:Location, context:string, fields:Record<string,unknown> }} Entry */
/** @typedef {{ before?:Entry, after?:Entry }} Change */
/** @typedef {{problems:string[], tasks:Change[], roadmap:Change[]}} Report */

const marks = z.array(z.object({ file: z.string(), line: z.number(), marker: z.string(), title: z.string() }));

/**
 * A dependency or child can change readiness without touching the task itself.
 *
 * @param {Project} project
 * @returns {Map<string, Entry>}
 */
function tasks (project) {
  const { blocked, needsAttention, ready } = computeReady(project);
  const states = new Map(ready.map(task => [task.id, 'ready']));
  for (const task of blocked) {
    states.set(task.id, 'blocked');
  }
  for (const task of needsAttention) states.set(task.id, 'needs attention');
  const blockers = new Map(blocked.map(task => [task.id, [...task.blockers, ...(task.children ?? [])].toSorted()]));
  const reasons = new Map(needsAttention.map(task => [task.id, task.reason]));
  /** @type {Map<string,string>} */
  const files = new Map();
  for (const fact of project.facts) {
    if (fact.kind === 'declaration' && 'file' in fact.at) {
      files.set(factKeyDisplay(fact.key), fact.at.file);
    }
  }
  return new Map(project.tasks.map(({ deps, id, labels, title, ...rest }) => [id, {
    context: id,
    title: title ?? id,
    at: { file: files.get(id) ?? '' },
    state: states.get(id) ?? rest.status ?? 'unknown',
    fields: {
      ...rest,
      labels: labels?.toSorted(),
      deps: deps.toSorted(),
      blockers: blockers.get(id),
      attention: reasons.get(id),
    },
  }]));
}

/**
 * Line numbers are citations. Match identical observations first within
 * each file, heading path and title. Never pair two different titles.
 *
 * @param {Project} project
 * @returns {Map<string, Entry[]>}
 */
function roadmap (project) {
  /** @type {Map<string, Entry[]>} */
  const groups = new Map();
  /**
   * @param {Entry} entry
   * @param {string[]} headings
   */
  function add (entry, headings) {
    const key = JSON.stringify([entry.at.file, headings, entry.title]);
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  for (const { annotation, checked, hasStrikethrough, headings, links, source, title } of project.items) {
    add({
      title,
      at: source,
      context: headings.join(' / '),
      state: checked ? 'checked' : 'open',
      fields: { annotation, links, strikethrough: Boolean(hasStrikethrough) },
    }, headings);
  }
  for (const snapshot of project.snapshots) {
    for (const { file, line, marker, title } of marks.parse(snapshot.metadata?.['markedItems'] ?? [])) {
      add({ title, at: { file, line }, context: 'Outside the checkbox count', state: marker, fields: {} }, []);
    }
  }
  return groups;
}

/**
 * @param {Project} base
 * @param {Project} head
 * @returns {Change[]}
 */
function roadmapChanges (base, head) {
  const previous = roadmap(base);
  const next = roadmap(head);
  /** @type {Change[]} */
  const changes = [];
  for (const [key, entries] of previous) {
    const candidates = next.get(key) ?? [];
    const unmatched = entries.filter(entry => {
      const match = candidates.findIndex(other => entry.state === other.state && isDeepStrictEqual(entry.fields, other.fields));
      if (match === -1) return true;
      candidates.splice(match, 1);
      return false;
    });
    if (unmatched[0] && candidates[0] && unmatched.length === 1 && candidates.length === 1) {
      changes.push({ before: unmatched[0], after: candidates[0] });
    } else {
      for (const before of unmatched) changes.push({ before });
      for (const after of candidates) changes.push({ after });
    }
    next.delete(key);
  }
  for (const entries of next.values()) {
    for (const after of entries) changes.push({ after });
  }
  return changes;
}

/**
 * @param {Project} base
 * @param {Project} head
 * @returns {Change[]}
 */
function taskChanges (base, head) {
  const next = tasks(head);
  /** @type {Change[]} */
  const changes = [];
  for (const [key, before] of tasks(base)) {
    const after = next.get(key);
    if (!after) changes.push({ before });
    else if (!isDeepStrictEqual(before, after)) changes.push({ before, after });
    next.delete(key);
  }
  for (const after of next.values()) changes.push({ after });
  return changes;
}

/**
 * @param {string} root
 * @returns {Promise<{project?:Project, problems:string[]}>}
 */
async function read (root) {
  try {
    const project = await loadProject({ root, config: false });
    const problems = new Set([...project.validation.errors, ...project.warnings]);
    for (const coverage of project.coverage) {
      if (coverage.state !== 'complete') problems.add(coverage.reason);
    }
    return { project, problems: [...problems] };
  } catch (err) {
    return { problems: [String(err)] };
  }
}

/**
 * Two explicit checkouts, one reader. A failed read is never an empty plan.
 *
 * @param {string} baseRoot
 * @param {string} headRoot
 * @returns {Promise<Report>}
 */
export async function compare (baseRoot, headRoot) {
  const [base, head] = await Promise.all([read(baseRoot), read(headRoot)]);
  const problems = [
    ...base.problems.map(message => `Base — ${message}`),
    ...head.problems.map(message => `Head — ${message}`),
  ];
  if (!base.project || !head.project || problems.length) return { problems, tasks: [], roadmap: [] };
  return {
    problems,
    tasks: taskChanges(base.project, head.project),
    roadmap: roadmapChanges(base.project, head.project),
  };
}
