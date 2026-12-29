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
 * @param {Pick<Awaited<ReturnType<typeof loadProject>>, 'contributions'|'items'|'tasks'>} project
 * @returns {Doubt[]}
 */
export function worthChecking ({ contributions, items, tasks }) {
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

  return tasks.flatMap(({ id, status, updated }) => {
    if (status === undefined || status === 'completed' || status === 'cancelled') return [];
    // Someone has been at the task after it was said, and still left it open.
    const evidence = (byTask.get(id) ?? []).filter(({ date }) => !date || !updated || updated.slice(0, 10) <= date);
    return evidence.length ? [{ id, status, evidence }] : [];
  });
}
