import { factKeyDisplay } from './extensions-projection-ids.js';
import { sourceAt } from './extensions-projection.js';
import { ANSWER_RE } from './schema.js';

/** @import { RevisionLocation, UrlLocation } from './extensions-contract-types.d.ts' */
/** @import { Task } from './extensions.js' */
/** @import { loadProject } from './project.js' */
/** @import { GlobalId, Status } from './schema.js' */

/**
 * @typedef Evidence
 * @property {string} from The extension that found it, or `checklist` for a checked item.
 * @property {string} title
 * @property {string} [date]
 * @property {boolean} [merged]
 * @property {{file:string,line?:number}|RevisionLocation|UrlLocation} at
 * @typedef Doubt
 * @property {GlobalId} id
 * @property {Status} status
 * @property {Evidence[]} evidence
 * @property {string[]} [ambiguous] Answers whose abbreviation fits several distinct revisions.
 * @property {string[]} [unmatched] Answers in the task that fit nothing that was said about it.
 */

/**
 * An answer is local to one task. Two contributors may report the same commit, but
 * an abbreviation shared by different commits cannot tell us which one it answers.
 *
 * @param {string[]} answers
 * @param {Evidence[]} claims
 * @returns {{answered:Set<Evidence>,ambiguous:string[],unmatched:string[]}}
 */
function resolveAnswers (answers, claims) {
  /** @type {Set<Evidence>} */
  const answered = new Set();
  /** @type {string[]} */
  const ambiguous = [];
  /** @type {string[]} */
  const unmatched = [];
  for (const answer of answers) {
    const matches = claims.filter(({ at }) => isAbout(answer, at));
    const revisions = new Set(matches.flatMap(({ at }) => 'revision' in at ? [at.revision.toLowerCase()] : []));
    if (!matches.length) unmatched.push(answer);
    else if (revisions.size > 1) ambiguous.push(answer);
    else for (const match of matches) answered.add(match);
  }
  return { answered, ambiguous, unmatched };
}

/**
 * @param {string} answer
 * @param {Evidence['at']} at
 * @returns {boolean}
 */
function isAbout (answer, at) {
  if (!ANSWER_RE.test(answer)) return false;
  const [name = ''] = answer.split(/\s/);
  if ('revision' in at) return at.revision.toLowerCase().startsWith(name.toLowerCase());
  return 'url' in at && at.url === name;
}

/**
 * Whether there is work left: a failed task is not done, and neither is a deferred one. A cancelled
 * task needs nothing more, and one without a valid status is an error of its own.
 *
 * @param {Status|undefined} status
 * @returns {status is Exclude<Status, 'completed'|'cancelled'>}
 */
export function isUnfinished (status) {
  return status !== undefined && status !== 'completed' && status !== 'cancelled';
}

/**
 * A projected ID can name two declarations, even with different structured keys.
 * Validation reports the conflict. Until it is fixed we cannot tell which row to edit.
 *
 * @param {Task[]} tasks
 * @returns {Task[]}
 */
export function unambiguousTasks (tasks) {
  /** @type {Map<GlobalId, boolean>} */
  const unique = new Map();
  for (const { id } of tasks) unique.set(id, !unique.has(id));
  return tasks.filter(({ id }) => unique.get(id));
}

/**
 * Open tasks that something says are done. Extensions say what they found and this compares it with
 * the status, so they never judge. Nor does this: it is a hint, and readiness does not see it.
 *
 * @param {Pick<Awaited<ReturnType<typeof loadProject>>, 'contributions'|'facts'|'items'|'tasks'>} project
 * @returns {{standing:Doubt[],settled:Doubt[],unmerged:Doubt[]}} A task can be in several, with different evidence.
 */
export function claimedDone ({ contributions, facts, items, tasks }) {
  /** @type {Map<string, Evidence[]>} */
  const byTask = new Map();
  /**
   * @param {string} id
   * @param {Evidence} evidence
   * @returns {void}
   */
  const add = (id, evidence) => {
    const found = byTask.get(id);
    if (found) found.push(evidence);
    else byTask.set(id, [evidence]);
  };

  for (const { about, checked, source, title } of items) {
    if (about !== undefined && checked) add(about, { from: 'checklist', title, at: source });
  }
  for (const { name, observations = [] } of contributions) {
    for (const { about, at, payload: { date, merged, title } } of observations) {
      add(factKeyDisplay(about), {
        from: name,
        title,
        ...(date !== undefined && { date }),
        ...(merged !== undefined && { merged }),
        at: 'file' in at ? sourceAt(at) : at,
      });
    }
  }
  // An issue is closed when the work is merged, while a file is changed on the branch that does it.
  const elsewhere = new Set(facts.flatMap(fact => fact.kind === 'declaration' && 'url' in fact.at ? factKeyDisplay(fact.key) : []));

  /** @type {ReturnType<typeof claimedDone>} */
  const found = { standing: [], settled: [], unmerged: [] };
  for (const task of tasks) {
    const { id, status } = task;
    const claims = byTask.get(id);
    if (!isUnfinished(status) || !claims?.length) continue;
    /** @type {Record<keyof typeof found, Evidence[]>} */
    const sorted = { standing: [], settled: [], unmerged: [] };
    const { ambiguous, answered, unmatched } = resolveAnswers(task.answered ?? [], claims);
    for (const evidence of claims) {
      const reopened = evidence.date !== undefined && task.reopened !== undefined && task.reopened >= evidence.date;
      if (elsewhere.has(id) && evidence.merged === false) sorted.unmerged.push(evidence);
      else sorted[reopened || answered.has(evidence) ? 'settled' : 'standing'].push(evidence);
    }
    for (const kind of /** @type {const} */ (['standing', 'settled', 'unmerged'])) {
      if (!sorted[kind].length) continue;
      found[kind].push({
        id,
        status,
        evidence: sorted[kind],
        ...(kind === 'standing' && ambiguous.length && { ambiguous }),
        ...(kind === 'standing' && unmatched.length && { unmatched }),
      });
    }
  }
  return found;
}

/**
 * @param {Parameters<typeof claimedDone>[0]} project
 * @returns {Doubt[]}
 */
export function worthChecking (project) {
  return claimedDone({ ...project, tasks: unambiguousTasks(project.tasks) }).standing;
}
