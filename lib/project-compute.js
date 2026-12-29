import {
  computeReady as computeTaskReady,
  computeStats as computeTaskStats,
} from './ready.js';

/** @import { loadProject } from './project.js' */
/** @import { ChecklistItem, Task } from './extensions.js' */

/**
 * Project-level composition over source-neutral task semantics.
 *
 * @param {Task[]|Awaited<ReturnType<typeof loadProject>>} input
 * @returns {ReturnType<typeof computeTaskReady> & {candidates?:ChecklistItem[]}}
 */
export function computeReady (input) {
  const result = computeTaskReady(Array.isArray(input) ? input : input.tasks);
  if (Array.isArray(input) || !input.sourceKinds.includes('checklist')) return result;
  return { ...result, candidates: input.items.filter(item => !item.checked) };
}

/**
 * @param {Task[]|Awaited<ReturnType<typeof loadProject>>} input
 * @param {number} [staleDays]
 * @param {Date} [now]
 * @returns {ReturnType<typeof computeTaskStats> & {candidates?:number,checklist?:{total:number,open:number,checked:number}}}
 */
export function computeStats (input, staleDays, now) {
  const taskSummary = computeTaskStats(Array.isArray(input) ? input : input.tasks, staleDays, now);
  if (Array.isArray(input) || !input.sourceKinds.includes('checklist')) return taskSummary;

  const open = input.items.filter(item => !item.checked).length;
  const checklist = { total: input.items.length, open, checked: input.items.length - open };
  if (input.sourceKinds.includes('graph')) {
    // `total` counts graph tasks, like every tally beside it. The checklist has its own.
    return {
      ...taskSummary,
      candidates: checklist.open,
      checklist,
    };
  }

  return {
    ...taskSummary,
    total: checklist.total,
    ready: 0,
    blocked: 0,
    candidates: checklist.open,
    byStatus: {
      ...taskSummary.byStatus,
      pending: checklist.open,
      completed: checklist.checked,
    },
  };
}
