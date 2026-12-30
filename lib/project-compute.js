import { isStatus } from './schema.js';
import { readProblems } from './source-diagnostics.js';
import { InputError } from './utils/errors.js';
import {
  computeReady as computeTaskReady,
  computeStats as computeTaskStats,
} from './ready.js';

/** @import { GlobalId, Status } from './schema.js' */
/** @import { Project } from './project.js' */
/** @import { ChecklistItem } from './extensions.js' */
/** @import { ReadonlyTask } from './extensions-contract-types.d.ts' */

/**
 * Array.isArray by itself narrows only mutable arrays in TypeScript.
 *
 * @param {readonly ReadonlyTask[]|Project} input
 * @returns {input is readonly ReadonlyTask[]}
 */
function isTaskList (input) {
  return Array.isArray(input);
}

/**
 * Project-level composition over source-neutral task semantics.
 *
 * @param {readonly ReadonlyTask[]|Project} input
 * @returns {ReturnType<typeof computeTaskReady> & {items?:ChecklistItem[],graphTaskCount?:number}}
 */
export function computeReady (input) {
  const result = computeTaskReady(isTaskList(input) ? input : input.tasks);
  if (isTaskList(input)) return result;
  return {
    ...result,
    ...(input.sourceKinds.includes('graph') && { graphTaskCount: input.tasks.length }),
    ...(input.sourceKinds.includes('checklist') && { items: input.items.filter(item => !item.checked) }),
  };
}

/**
 * @typedef Section
 * @property {string[]} headings
 * @property {ChecklistItem['source']} source First open item, or the first item when all are checked.
 * @property {number} open
 * @property {number} checked
 */

/**
 * Group by the exact category in one file. Each item contributes once, only
 * to its own heading path. A heading without items makes no progress claim.
 *
 * @param {ChecklistItem[]} items
 * @returns {Section[]}
 */
function checklistSections (items) {
  /** @type {Map<string, Section>} */
  const sections = new Map();
  for (const { checked, headings, source } of items) {
    const key = JSON.stringify([source.file, headings]);
    let section = sections.get(key);
    if (!section) {
      section = { headings: [...headings], source: { ...source }, open: 0, checked: 0 };
      sections.set(key, section);
    } else if (!checked && !section.open) section.source = { ...source };
    section[checked ? 'checked' : 'open']++;
  }
  return [...sections.values()];
}

/**
 * @typedef ProjectStats
 * @property {ReturnType<typeof computeTaskStats>} [graph]
 * @property {{total:number,open:number,checked:number}} [checklist]
 * @property {Section[]} [sections]
 */

/**
 * Count a list of graph tasks directly.
 *
 * @overload
 * @param {readonly ReadonlyTask[]} input
 * @param {number} [staleDays]
 * @param {Date} [now]
 * @returns {ReturnType<typeof computeTaskStats>}
 */
/**
 * Count each selected kind of work separately. An absent kind has no tally.
 *
 * @overload
 * @param {Project} input
 * @param {number} [staleDays]
 * @param {Date} [now]
 * @returns {ProjectStats}
 */
/**
 * @param {readonly ReadonlyTask[]|Project} input
 * @param {number} [staleDays] Non-negative, rounded down to whole days. Defaults to 30.
 * @param {Date} [now] Reference time for the age of an active claim.
 * @throws {InputError} EUSAGE for an invalid threshold or reference date.
 * @returns {ProjectStats|ReturnType<typeof computeTaskStats>}
 */
export function computeStats (input, staleDays, now) {
  if (isTaskList(input)) return computeTaskStats(input, staleDays, now);

  // Validate time arguments even on a checklist-only project.
  const graph = computeTaskStats(input.tasks, staleDays, now);
  /** @type {ProjectStats} */
  const summary = {};
  if (input.sourceKinds.includes('graph')) summary.graph = graph;
  if (input.sourceKinds.includes('checklist')) {
    const total = input.items.length;
    const sections = checklistSections(input.items);
    const open = sections.reduce((sum, section) => sum + section.open, 0);
    summary.checklist = { total, open, checked: total - open };
    summary.sections = sections;
  }
  return summary;
}

/**
 * A status matches a row, not a readiness verdict. Keep the scope of the
 * check visible even when the matching rows are empty or the source of a
 * problem has a different status. Contributions never supply task state.
 *
 * @param {Project} project
 * @param {Status} status
 * @returns {Pick<Project, 'tasks'|'items'|'coverage'> & ReturnType<typeof readProblems> & {
 *   status:Status,
 *   hint?:string,
 *   searched:{ tasks:number, items:number },
 *   attention:Array<{id:GlobalId,reason:string}>
 * }}
 */
export function filterProject (project, status) {
  if (!isStatus(status)) throw new InputError('Expected a task status', undefined, 'EUSAGE');
  const { coverage, items, sourceKinds, tasks } = project;
  const checked = status === 'completed' ? true : (status === 'pending' ? false : undefined);
  const { blocked, needsAttention } = computeTaskReady(tasks);
  return {
    status,
    searched: { tasks: tasks.length, items: items.length },
    tasks: tasks.filter(task => task.status === status),
    items: checked === undefined ? [] : items.filter(item => item.checked === checked),
    ...(checked === undefined && sourceKinds.includes('checklist') && {
      hint: `Only graph tasks can match ${status}. Checklists show pending (unchecked) and completed (checked).`,
    }),
    coverage,
    ...readProblems(project),
    attention: [
      ...needsAttention.map(({ id, reason }) => ({ id, reason })),
      ...blocked.flatMap(({ attention, id }) => (attention ?? []).map(reason => ({ id, reason }))),
    ],
  };
}
