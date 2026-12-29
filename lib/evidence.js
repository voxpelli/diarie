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
 * @property {string[]} [unmatched] Answers in the task that fit nothing that was said about it.
 */

/**
 * What a task has to say to a claim is what settles it, and not that someone touched the task. An
 * issue on a web site has no place for that, but opening it again says the same.
 *
 * @param {Pick<Task, 'answered'|'reopened'>} task
 * @param {Evidence} evidence
 * @returns {boolean}
 */
function isAnswered ({ answered = [], reopened }, { at, date }) {
  if (date !== undefined && reopened !== undefined && reopened >= date) return true;
  return answered.some(answer => isAbout(answer, at));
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
    if (!isUnfinished(status)) continue;
    /** @type {Record<keyof typeof found, Evidence[]>} */
    const sorted = { standing: [], settled: [], unmerged: [] };
    const claims = byTask.get(id) ?? [];
    for (const evidence of claims) {
      if (elsewhere.has(id) && evidence.merged === false) sorted.unmerged.push(evidence);
      else sorted[isAnswered(task, evidence) ? 'settled' : 'standing'].push(evidence);
    }
    for (const kind of /** @type {const} */ (['standing', 'settled', 'unmerged'])) {
      if (!sorted[kind].length) continue;
      // A commit that is squashed, rebased or amended gets a new name, and the answer keeps the old one.
      const unmatched = kind === 'standing' ? (task.answered ?? []).filter(answer => !claims.some(({ at }) => isAbout(answer, at))) : [];
      found[kind].push({ id, status, evidence: sorted[kind], ...(unmatched.length && { unmatched }) });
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
