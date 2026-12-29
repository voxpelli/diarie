import { claimedDone, isUnfinished, unambiguousTasks } from './evidence.js';
import { factKeyDisplay } from './extensions-projection-ids.js';
import { sourceAt } from './extensions-projection.js';

/** @import { Coverage, FactKey, ProviderId, UrlLocation } from './extensions-contract-types.d.ts' */
/** @import { Doubt } from './evidence.js' */
/** @import { loadProject } from './project.js' */
/** @import { GlobalId, Status } from './schema.js' */

/** @typedef {{id:GlobalId,status:Status}} TaskState */

/**
 * @typedef Subject What the disagreement is about, and where to change it.
 * @property {GlobalId} id
 * @property {Status} status
 * @property {FactKey} [key] The authored key. A slash in the display ID may belong to either component.
 * @property {ProviderId} [provider] Which source declared the task.
 * @property {{file:string,line?:number}|UrlLocation} [at]
 */

/**
 * @typedef {Subject & Doubt & {kind:'claimed-done'}} ClaimedDone An open task that something says is done.
 * @typedef {Subject & {kind:'closed-early',waitsFor:TaskState[],openChildren:TaskState[]}} ClosedEarly A completed task that depends on an unfinished one, or has one inside it.
 * @typedef {ClaimedDone|ClosedEarly} Disagreement
 */

/**
 * @typedef Reconciliation
 * @property {Disagreement[]} disagreements
 * @property {ClaimedDone[]} settled What the task has answered already.
 * @property {ClaimedDone[]} unmerged What is only said on a branch, about a task that is not in it.
 * @property {string[]} compared Who brought evidence. Empty is not agreement: nobody was asked.
 * @property {Coverage[]} coverage How much of the tasks and the evidence was read.
 * @property {{name:string,code:string,error:string}[]} unavailable Contributors that could not answer.
 * @property {string[]} messages What the contributors had to say about their answers.
 * @property {string[]} errors Errors in the task graph.
 * @property {string[]} warnings Input that changed or was left out.
 */

/**
 * Compare what the tasks say with what else is known, and leave the judging to the reader.
 *
 * @param {Awaited<ReturnType<typeof loadProject>>} project
 * @returns {Reconciliation}
 */
export function reconcileProject (project) {
  const { contributions, facts, items } = project;
  const tasks = unambiguousTasks(project.tasks);
  /** @type {Map<string, Pick<Subject, 'at'|'key'|'provider'>>} */
  const declaredAt = new Map();
  for (const { facts: sourceFacts, provider } of project.snapshots) {
    for (const fact of sourceFacts) {
      if (fact.kind !== 'declaration') continue;
      const { at, key } = fact;
      declaredAt.set(factKeyDisplay(key), { key, provider, at: 'file' in at ? sourceAt(at) : at });
    }
  }
  /**
   * @param {Doubt} doubt
   * @returns {ClaimedDone}
   */
  const claimed = ({ id, status, ...rest }) => ({ id, status, kind: 'claimed-done', ...rest, ...declaredAt.get(id) });

  const { settled, standing, unmerged } = claimedDone({ contributions, facts, items, tasks });
  /** @type {Map<GlobalId, TaskState>} */
  const open = new Map();
  /** @type {Map<GlobalId, TaskState[]>} */
  const children = new Map();
  for (const { id, parent, status, type } of tasks) {
    if (!isUnfinished(status)) continue;
    open.set(id, { id, status });
    // A milestone inside a task is a marker, which `ready` does not wait for either.
    if (parent && type === 'task') children.set(parent, [...children.get(parent) ?? [], { id, status }]);
  }
  /** @type {ClosedEarly[]} */
  const early = tasks.flatMap(({ deps, id, status }) => {
    if (status !== 'completed') return [];
    const waitsFor = deps.flatMap(dep => open.get(dep) ?? []);
    const openChildren = children.get(id) ?? [];
    if (!waitsFor.length && !openChildren.length) return [];
    return [{ id, status, kind: /** @type {const} */ ('closed-early'), waitsFor, openChildren, ...declaredAt.get(id) }];
  });

  const witnesses = contributions.filter(({ observations }) => observations !== undefined);
  return {
    disagreements: [...standing.map(doubt => claimed(doubt)), ...early],
    settled: settled.map(doubt => claimed(doubt)),
    unmerged: unmerged.map(doubt => claimed(doubt)),
    compared: [...(items.some(({ about }) => about !== undefined) ? ['checklist'] : []), ...witnesses.map(({ name }) => name)],
    // A task that was not read cannot disagree, so what the sources missed counts too.
    coverage: [...project.coverage, ...witnesses.flatMap(({ coverage = [] }) => coverage)],
    unavailable: contributions.flatMap(entry => entry.error === undefined ? [] : [entry]),
    messages: contributions.flatMap(({ messages = [] }) => messages),
    errors: project.validation.errors,
    warnings: project.warnings,
  };
}
