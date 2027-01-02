import { isDeepStrictEqual } from 'node:util';
import { isStringArray } from '@voxpelli/typed-utils';

/** @import { Change, Entry, Report } from './compare.js' */
/** @typedef {{ repo:string, base:string, head:string, directories?:[string,string] }} Revisions */
/** @typedef {{ ready:boolean, title:string, causes:Array<{id:string, kind:string}> }} Reason */
/** @typedef {{ anchor:string, change:Change, reason?:Reason, unblocked:Set<string> }} IndexedTask */
/** @typedef {Map<string, IndexedTask>} TaskIndex */
/** @typedef {{ title:string, symbol:'locked'|'unlocked'|'attention'|'completed'|'tasks'|'file'|'link', items:Change[], note:string }} Section */

/**
 * @param {Change} change
 * @returns {string}
 */
export function stateLabel (change) {
  const { after, before } = change;
  const item = after ?? before;
  if (!item) return '';
  let { state } = item;
  if (before && after) {
    state = before.state === after.state ? `Still ${state}` : `${before.state} → ${state}`;
  } else if (!item.unlinked) {
    state = after ? `Added · ${state}` : `Removed from plan · was ${state}`;
  }
  return state;
}

const labels = new Map([
  ['blockers', 'Dependencies blocking this task'], ['children', 'Child tasks blocking this task'],
  ['status', 'Recorded status'], ['deps', 'Dependencies'], ['attention', 'Needs attention'],
  ['issue_refs', 'Issue references'],
]);

/**
 * @param {string} key
 * @returns {string}
 */
export function label (key) {
  return labels.get(key) ?? (key.charAt(0).toUpperCase() + key.slice(1).replaceAll('_', ' '));
}

/**
 * @param {number} count
 * @param {string} noun
 * @returns {string}
 */
export function total (count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Explain a readiness transition only when we can account for every blocker.
 * A removed relationship or missing task is not evidence of completion.
 *
 * @param {Entry} before
 * @param {Entry} after
 * @param {TaskIndex} tasks
 * @returns {Reason | undefined}
 */
function readinessReason (before, after, tasks) {
  const ready = before.state === 'blocked' && after.state === 'ready';
  if (!ready && !(before.state === 'ready' && after.state === 'blocked')) return;
  const { attention, blockers, children } = (ready ? before : after).fields;
  if (attention || !isStringArray(blockers) || !isStringArray(children)) return;
  const { deps } = after.fields;
  const retainedDeps = new Set(isStringArray(deps) ? deps : []);
  /** @type {Reason['causes']} */
  const reasons = [];
  for (const [kind, ids] of /** @type {const} */ ([['dependency', blockers], ['child task', children]])) {
    for (const id of ids) {
      const task = tasks.get(id);
      if (ready) {
        const current = task?.change.after;
        if (!task?.change.before || task.change.before.state === 'completed' || current?.fields['status'] !== 'completed') return;
        const retained = kind === 'dependency'
          ? retainedDeps.has(id)
          : current.fields['parent'] === after.context;
        if (!retained) return;
      }
      reasons.push({ id, kind });
    }
  }
  if (!reasons.length) return;
  const title = ready ? 'Why it’s ready' : 'Why it’s blocked';
  return { ready, title, causes: reasons };
}

/**
 * Link in both directions only after the entire transition is explained.
 *
 * @param {Change[]} tasks
 * @returns {TaskIndex}
 */
function indexTasks (tasks) {
  /** @type {TaskIndex} */
  const index = new Map();
  for (const [i, change] of tasks.entries()) {
    const task = change.after ?? change.before;
    if (task) index.set(task.context, { anchor: `task-${i + 1}`, change, unblocked: new Set() });
  }
  for (const task of index.values()) {
    const { after, before } = task.change;
    if (!before || !after) continue;
    const reason = readinessReason(before, after, index);
    if (!reason) continue;
    task.reason = reason;
    if (reason.ready) {
      for (const { id } of reason.causes) index.get(id)?.unblocked.add(after.context);
    }
  }
  return index;
}

/**
 * @param {Reason} reason
 * @param {(id:string)=>string} link
 * @returns {string[]}
 */
export function explain ({ causes, ready }, link) {
  return causes.map(({ id, kind }) => ready
    ? `${kind === 'dependency' ? 'Dependency' : 'Child task'} ${link(id)} was completed.`
    : `Waiting on ${kind} ${link(id)}.`);
}

/**
 * @param {Entry} item
 * @param {Entry} [before]
 * @param {IndexedTask} [task]
 * @returns {string[]}
 */
export function fieldsFor (item, before, task) {
  const keys = new Set([...Object.keys(before?.fields ?? {}), ...Object.keys(item.fields)]);
  if (task?.reason) {
    keys.delete('blockers');
    keys.delete('children');
  }
  return [...keys].filter(key => {
    const value = item.fields[key];
    return before
      ? !isDeepStrictEqual(before.fields[key], value)
      : value !== undefined && value !== false && !(isStringArray(value) && !value.length);
  });
}

/**
 * @param {Change} change
 * @returns {'added'|'removed'|'revised'}
 */
function action ({ after, before }) {
  return before ? (after ? 'revised' : 'removed') : 'added';
}

/**
 * An addition or a disappearance alone cannot establish a transition.
 *
 * @param {Change} change
 * @returns {string}
 */
function outcome (change) {
  const { after, before } = change;
  if (!before || !after) return action(change);
  if (before.state === after.state) return after.state === 'blocked' ? 'stillBlocked' : 'revised';
  switch (after.state) {
    case 'ready': return 'becameReady';
    case 'blocked': return 'becameBlocked';
    case 'needs attention': return 'needsAttention';
    case 'completed': return 'completed';
    default: return 'revised';
  }
}

/** @typedef {Change & { id:string, outcome:string, causes:Reason['causes'], helpedUnblock:string[] }} TaskChange */
/** @typedef {{ file:string, action:string, at:Entry['at'], items:Change[] }} PathChange */
/** @typedef {{ tasks:number, taskOutcomes:Record<string,number>, roadmapItems:number, linkedPaths:number }} Counts */
/** @typedef {{ base:string, head:string, repo?:string }} Sources */
/** @typedef {{ summary:Counts, tasks:TaskChange[], roadmap:Array<Change & {action:string}>, linkedPaths:PathChange[] }} Changes */

/**
 * Keep scope changes separate from edits, even when a whole subtree leaves
 * the comparison. Omit change arrays altogether for an incomplete read.
 *
 * @param {Report} report
 * @param {Sources} sources
 * @returns {{ version:number, sources:Sources } & ({ error:string, code:string, problems:string[] } | Changes)}
 */
export function comparisonData (report, sources) {
  const info = { version: 1, sources };
  if (report.problems.length) {
    return { ...info, error: 'Comparison unavailable', code: report.code ?? 'EREAD', problems: report.problems };
  }
  const { index, paths } = summarize(report);
  const tasks = [...index].map(([id, { change, reason, unblocked }]) => ({
    id,
    outcome: outcome(change),
    causes: reason?.causes ?? [],
    helpedUnblock: [...unblocked],
    ...change,
  }));
  const taskOutcomes = Object.fromEntries([...Map.groupBy(tasks, task => task.outcome)].map(([key, group]) => [key, group.length]));
  const roadmap = report.roadmap.filter(change => !(change.before ?? change.after)?.unlinked)
    .map(change => ({ action: action(change), ...change }));
  /** @type {PathChange[]} */
  const linkedPaths = [];
  for (const items of paths.values()) {
    const first = items[0];
    const item = first?.after ?? first?.before;
    if (!item?.unlinked) continue;
    linkedPaths.push({ file: item.at.file, action: first?.after ? 'linked' : 'unlinked', at: item.unlinked, items });
  }
  const summary = { tasks: tasks.length, taskOutcomes, roadmapItems: roadmap.length, linkedPaths: linkedPaths.length };
  return { ...info, summary, tasks, roadmap, linkedPaths };
}

/**
 * The same partition, totals and evidence for every presentation.
 *
 * @param {Report} report
 * @returns {{ title:string, parts:Section[], index:TaskIndex, paths:Map<string|undefined,Change[]>, compact:boolean, grouped:boolean, entries:number, byFile:boolean }}
 */
export function summarize ({ problems, roadmap, tasks }) {
  const index = indexTasks(tasks);

  const groups = Map.groupBy(tasks, outcome);
  const ordinary = roadmap.filter(change => !(change.before ?? change.after)?.unlinked);
  const scope = roadmap.filter(change => (change.before ?? change.after)?.unlinked);
  const paths = Map.groupBy(scope, ({ after, before }) => (after ?? before)?.at.file);
  const entries = tasks.length + ordinary.length + paths.size;
  const compact = entries > 8;
  /** @type {Section[]} */
  const parts = [];
  /**
   * @param {string} title
   * @param {Section['symbol']} symbol
   * @param {Change[]} items
   */
  function group (title, symbol, items) {
    const actions = Map.groupBy(items, action);
    const note = symbol === 'file' || (items.length > 1 && symbol === 'tasks')
      ? [...actions].map(([action, changes]) => `${changes.length} ${action}`).join(' · ')
      : '';
    parts.push({ title, symbol, items, note });
  }
  const transitions = /** @type {const} */ ([
    ['needsAttention', 'now requiring attention', 'attention'], ['becameBlocked', 'became blocked', 'locked'],
    ['becameReady', 'became ready', 'unlocked'], ['completed', 'marked completed', 'completed'], ['stillBlocked', 'still blocked', 'locked'],
  ]);
  for (const [state, phrase, symbol] of transitions) {
    const items = groups.get(state);
    if (!items) continue;
    groups.delete(state);
    group(`${total(items.length, 'task')} ${phrase}`, symbol, items);
  }
  const files = Map.groupBy(ordinary, item => (item.after ?? item.before)?.at.file ?? '');
  const byFile = compact && files.size > 1;
  for (const { items, name } of [
    { items: tasks.filter(change => groups.has(outcome(change))), name: 'task' },
    { items: byFile ? [] : ordinary, name: 'roadmap item' },
  ]) {
    if (!items.length) continue;
    const first = items[0];
    const verb = first && items.length === 1 ? action(first) : 'changed';
    group(`${total(items.length, name)} ${verb === 'removed' ? 'removed from plan' : verb}`, name === 'task' ? 'tasks' : 'file', items);
  }
  if (byFile) {
    for (const [file, items] of files) group(file, 'file', items);
  }
  if (paths.size) {
    const added = [...paths.values()].filter(items => items[0]?.after).length;
    const note = [added && `${added} newly linked`, paths.size > added && `${paths.size - added} no longer linked`].filter(Boolean).join(' · ');
    parts.push({ title: `${total(paths.size, 'linked path')} changed`, symbol: 'link', items: [], note });
  }
  const counts = [
    tasks.length && total(tasks.length, 'task'),
    ordinary.length && total(ordinary.length, 'roadmap item'),
    paths.size && total(paths.size, 'linked path'),
  ].filter(Boolean);
  const grouped = parts.length > 1;
  const title = grouped
    ? counts.join(' · ') + (counts.length === 1 ? ' changed' : '')
    : parts[0]?.title ?? 'No plan changes detected';
  return { title: problems.length ? 'Comparison unavailable' : title, parts, index, paths, compact, grouped, entries, byFile };
}
