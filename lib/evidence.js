import { factKeyDisplay } from './extensions-projection-ids.js';
import { sourceAt } from './extensions-projection.js';

/** @import { RevisionLocation, UrlLocation } from './extensions-contract-types.d.ts' */
/** @import { loadProject } from './project.js' */
/** @import { GlobalId, Status } from './schema.js' */

/**
 * @typedef Evidence
 * @property {string} from The extension that found it, or `checklist` for a checked item.
 * @property {string} title
 * @property {string} [date]
 * @property {{file:string,line?:number}|RevisionLocation|UrlLocation} at
 * @typedef Doubt
 * @property {GlobalId} id
 * @property {Status} status
 * @property {Evidence[]} evidence
 */

/**
 * Open tasks that something says are done. Extensions say what they found and this compares it with
 * the status, so they never judge. Nor does this: it is a hint, and readiness does not see it.
 *
 * What was said is settled once someone has been at the task on a later day and still left it open.
 *
 * @param {Pick<Awaited<ReturnType<typeof loadProject>>, 'contributions'|'items'|'tasks'>} project
 * @returns {{standing:Doubt[],settled:Doubt[]}} A task can be in both, with different evidence.
 */
export function claimedDone ({ contributions, items, tasks }) {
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
    for (const { about, at, payload: { date, title } } of observations) {
      add(factKeyDisplay(about), { from: name, title, ...(date !== undefined && { date }), at: 'file' in at ? sourceAt(at) : at });
    }
  }

  /** @type {{standing:Doubt[],settled:Doubt[]}} */
  const found = { standing: [], settled: [] };
  for (const { id, status, updated } of tasks) {
    if (status === undefined || status === 'completed' || status === 'cancelled') continue;
    const evidence = byTask.get(id) ?? [];
    const isSettled = (/** @type {Evidence} */ { date }) => Boolean(date && updated && updated.slice(0, 10) > date);
    const standing = evidence.filter(entry => !isSettled(entry));
    const settled = evidence.filter(entry => isSettled(entry));
    if (standing.length) found.standing.push({ id, status, evidence: standing });
    if (settled.length) found.settled.push({ id, status, evidence: settled });
  }
  return found;
}

/**
 * @param {Parameters<typeof claimedDone>[0]} project
 * @returns {Doubt[]}
 */
export function worthChecking (project) {
  return claimedDone(project).standing;
}
