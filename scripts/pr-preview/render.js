import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { isStringArray } from '@voxpelli/typed-utils';

import { plainText } from '../../lib/utils/plain-text.js';

/** @import { Change, Entry, Report } from './compare.js' */
/** @typedef {{ repo:string, base:string, head:string }} Revisions */
/** @typedef {{ anchor:string, change:Change, reason:string, unblocked:Set<string> }} IndexedTask */
/** @typedef {Map<string, IndexedTask>} TaskIndex */

const brand = new URL('../../brand/', import.meta.url);
// The standalone SVG defines its own palette. Inline, it inherits the shared tokens.
const lockup = readFileSync(new URL('diarie-lockup.svg', brand), 'utf8').replace(/<style>.*?<\/style>/s, '');
const css = [
  readFileSync(new URL('tokens.css', brand), 'utf8'),
  font('Fraunces', 'Fraunces-VF', '100 900'),
  font('Fragment Mono', 'FragmentMono-Regular', '400'),
  readFileSync(new URL('style.css', import.meta.url), 'utf8'),
].join('\n');

/**
 * Keep each offline font together with its license in the downloaded report.
 *
 * @param {string} family
 * @param {string} file
 * @param {string} weight
 * @returns {string}
 */
function font (family, file, weight) {
  const license = readFileSync(new URL(`fonts/${family.replaceAll(' ', '')}-OFL.txt`, brand), 'utf8');
  const bytes = readFileSync(new URL(`fonts/${file}.woff2`, brand), 'base64');
  return `/* ${license} */
@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url(data:font/woff2;base64,${bytes}) format("woff2") }`;
}

// Native radio controls work in the sandbox without script or storage access.
const appearance = `<fieldset aria-label="Color theme">
  <label title="Follow system theme"><input type="radio" name="theme" value="system" aria-label="System" checked>
    <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8"/></svg></label>
  <label title="Light theme"><input type="radio" name="theme" value="light" aria-label="Light">
    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></label>
  <label title="Dark theme"><input type="radio" name="theme" value="dark" aria-label="Dark">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/></svg></label>
</fieldset>`;

const layout = `<fieldset class="layout" aria-label="Comparison layout">
  <label><input type="radio" name="layout" value="split" checked>
    <svg aria-hidden="true" viewBox="0 0 20 20"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M10 3v14"/></svg>Split</label>
  <label><input type="radio" name="layout" value="unified">
    <svg aria-hidden="true" viewBox="0 0 20 20"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M2 10h16"/></svg>Unified</label>
</fieldset>`;

const icons = {
  chevron: 'm7 4 6 6-6 6',
  completed: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10l3 3 5-6',
  attention: 'M10 2 1 18h18L10 2Zm0 6v3m0 3v.2',
  tasks: 'M3 5l1 1 2-3m3 2h8M3 10l1 1 2-3m3 2h8M3 15l1 1 2-3m3 2h8',
  file: 'M12 2H5v16h11V6l-4-4Zm0 0v5h4M8 11h5m-5 3h4',
  repo: 'M4 16V4a2 2 0 0 1 2-2h10v13H6a1.5 1.5 0 0 0 0 3h1m8-3v3h1M7 5v6',
  compare: 'M5 6v8a2 2 0 1 0 0 4 2 2 0 0 0 0-4M2 8l3-3 3 3m7 6V6a2 2 0 1 0 0-4 2 2 0 0 0 0 4m-3 6 3 3 3-3',
  link: 'M7 13l6-6m-5 1-4 4a3 3 0 0 0 4 4l3-3m1-1 4-4a3 3 0 0 0-4-4L9 7',
  external: 'M6 14 15 5M6 5h9v9',
  branch: 'M4 3v7a3 3 0 0 0 3 3h9m-4-4 4 4-4 4',
  unlocked: 'M6 9V6a4 4 0 0 1 7.9-1M5 9h10a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 15 18H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 9Zm5 3.5v2',
  locked: 'M6 9V6a4 4 0 0 1 8 0v3M5 9h10a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 15 18H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 9Zm5 3.5v2',
};

/**
 * @param {keyof typeof icons} name
 * @returns {string}
 */
function icon (name) {
  return `<svg aria-hidden="true" class="icon icon-${name}" viewBox="0 0 20 20"><path d="${icons[name]}"/></svg>`;
}

/**
 * @param {string} value
 * @returns {string}
 */
function text (value) {
  return plainText(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * @param {string} value
 * @returns {string}
 */
function prose (value) {
  return text(value).replaceAll(/`([^`]+)`/g, '<code>$1</code>');
}

/**
 * @param {Entry['at']} location
 * @param {string} label
 * @param {string} url
 * @param {boolean} [shared] The path already appears beside both revision links.
 * @returns {string}
 */
function source ({ file, line }, label, url, shared = false) {
  if (!file) return '';
  const place = `${text(file)}${line ? `:${line}` : ''}`;
  const citation = shared ? label : `${label} · <code>${place}</code>`;
  const path = file.split('/').map(segment => encodeURIComponent(segment)).join('/');
  return url ? `<a aria-label="${label} · ${place}" href="${url}/${path}${line ? `#L${line}` : ''}">${citation}${icon('external')}</a>` : `<span>${citation}</span>`;
}

/**
 * @param {Change} change
 * @param {Revisions} refs
 * @returns {string}
 */
function sources ({ after, before }, { base, head, repo }) {
  const at = after?.at ?? before?.at;
  if (!at?.file) return '';
  const shared = !before || !after || (before.at.file === after.at.file && before.at.line === after.at.line);
  const file = shared ? `<code>${text(at.file)}${at.line ? `:${at.line}` : ''}</code>` : '';
  const url = repo && `https://github.com/${repo}/blob/`;
  const from = before ? source(before.at, 'Before', url && url + base, shared) : '';
  const to = after ? source(after.at, 'After', url && url + head, shared) : '';
  return `<div class="sources">${icon('file')}${file}${from}${to}</div>`;
}

/**
 * @param {unknown} value
 * @param {TaskIndex} [related]
 * @param {boolean} [format]
 * @returns {string}
 */
function show (value, related, format = false) {
  if (value === undefined) return 'None';
  const display = format ? prose : text;
  if (!Array.isArray(value)) return display(String(value));
  /** @type {unknown[]} */
  const items = value;
  if (!items.length) return 'None';
  return `<ul>${items.map(item => {
    const id = String(item);
    const task = related?.get(id);
    if (!task) return `<li>${display(id)}</li>`;
    const note = task.change.before?.state !== 'completed' && task.change.after?.state === 'completed' ? ' (now completed)' : '';
    return `<li><a href="#${task.anchor}">${text(id)}</a>${note}</li>`;
  }).join('')}</ul>`;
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
function label (key) {
  return labels.get(key) ?? text(key.charAt(0).toUpperCase() + key.slice(1).replaceAll('_', ' '));
}

/**
 * Keep the original order and duplicates. Only fold identical runs at
 * the edges, so a move never looks like an unchanged list.
 *
 * @param {unknown[]} before
 * @param {unknown[]} after
 * @param {boolean} format
 * @returns {string}
 */
function listDiff (before, after, format) {
  const size = Math.min(before.length, after.length);
  let start = 0;
  let end = 0;
  while (start < size && before[start] === after[start]) start++;
  while (end < size - start && before.at(-end - 1) === after.at(-end - 1)) end++;
  /**
   * @param {unknown[]} items
   * @returns {string}
   */
  const common = items => items.length
    ? `<details><summary>${items.length} unchanged</summary>${show(items, undefined, format)}</details>`
    : '';
  const left = before.slice(start, before.length - end);
  const right = after.slice(start, after.length - end);
  return common(before.slice(0, start)) +
    `<div class="pair">${left.length ? `<div><b>${right.length ? 'Before' : 'Removed'}</b>${show(left, undefined, format)}</div>` : ''}
    ${right.length ? `<div class="new"><b>${left.length ? 'After' : 'Added'}</b>${show(right, undefined, format)}</div>` : ''}</div>` +
    common(before.slice(before.length - end));
}

/**
 * Explain a readiness transition only when we can account for every blocker.
 * A removed relationship or missing task is not evidence of completion.
 *
 * @param {Entry} before
 * @param {Entry} after
 * @param {TaskIndex} tasks
 * @returns {{ description:string, completed:Set<string> } | undefined}
 */
function readinessReason (before, after, tasks) {
  const ready = before.state === 'blocked' && after.state === 'ready';
  if (!ready && !(before.state === 'ready' && after.state === 'blocked')) return;
  const { attention, blockers, children } = (ready ? before : after).fields;
  if (attention || !isStringArray(blockers) || !isStringArray(children)) return;
  const { deps } = after.fields;
  const retainedDeps = new Set(isStringArray(deps) ? deps : []);
  /** @type {Set<string>} */
  const completed = new Set();
  /** @type {string[]} */
  const reasons = [];
  for (const [kind, ids] of /** @type {const} */ ([['dependency', blockers], ['child task', children]])) {
    for (const id of ids) {
      const task = tasks.get(id);
      const link = task ? `<a href="#${task.anchor}">${text(id)}</a>` : text(id);
      if (ready) {
        const current = task?.change.after;
        if (!task?.change.before || task.change.before.state === 'completed' || current?.fields['status'] !== 'completed') return;
        const retained = kind === 'dependency'
          ? retainedDeps.has(id)
          : current.fields['parent'] === after.context;
        if (!retained) return;
        completed.add(id);
        reasons.push(`${kind === 'dependency' ? 'Dependency' : 'Child task'} ${link} was completed.`);
      } else {
        reasons.push(`Waiting on ${kind} ${link}.`);
      }
    }
  }
  if (!reasons.length) return;
  const title = ready ? 'Why it’s ready' : 'Why it’s blocked';
  const description = `<dt class="reason ${ready ? 'clear' : 'waiting'}">${icon(ready ? 'unlocked' : 'locked')}${title}</dt>
    <dd>${reasons.join('<br>')}</dd>`;
  return { description, completed };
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
    if (task) index.set(task.context, { anchor: `task-${i + 1}`, change, reason: '', unblocked: new Set() });
  }
  for (const task of index.values()) {
    const { after, before } = task.change;
    if (!before || !after) continue;
    const reason = readinessReason(before, after, index);
    if (!reason) continue;
    task.reason = reason.description;
    for (const id of reason.completed) index.get(id)?.unblocked.add(after.context);
  }
  return index;
}

/**
 * @param {Entry} before
 * @param {Entry} after
 * @param {TaskIndex} [tasks]
 * @returns {string}
 */
function differences (before, after, tasks) {
  const keys = new Set([...Object.keys(before.fields), ...Object.keys(after.fields)]);
  const task = tasks?.get(after.context);
  /** @type {string[]} */
  const fields = [];
  if (task?.reason) {
    fields.push(task.reason);
    keys.delete('blockers');
    keys.delete('children');
  }
  if (task?.unblocked.size) {
    fields.push(`<dt class="reason clear">${icon('unlocked')}Helped unblock ${total(task.unblocked.size, 'task')}</dt>
      <dd>${show([...task.unblocked], tasks)}</dd>`);
  }
  for (const key of keys) {
    const left = before.fields[key];
    const right = after.fields[key];
    if (isDeepStrictEqual(left, right)) continue;
    const related = ['blockers', 'children', 'deps'].includes(key) ? tasks : undefined;
    if (key === 'description' && typeof left === 'string' && left && typeof right === 'string' && right.startsWith(left)) {
      fields.push(`<dt>Description</dt><dd><details><summary>Unchanged text</summary>${prose(left)}</details>
        <div class="pair"><div class="new"><b>Appended</b>${prose(right.slice(left.length))}</div></div></dd>`);
    } else if (!related && isStringArray(left) && isStringArray(right)) {
      fields.push(`<dt>${label(key)} <small>${left.length} → ${right.length}</small></dt><dd>${listDiff(left, right, key === 'acceptance_criteria')}</dd>`);
    } else {
      fields.push(`<dt>${label(key)}</dt><dd class="pair"><div><b>Before</b>${show(left, related, key === 'description')}</div>
        <div class="new"><b>After</b>${show(right, related, key === 'description')}</div></dd>`);
    }
  }
  return fields.length ? `<dl>${fields.join('')}</dl>` : '';
}

/**
 * @param {Entry} item
 * @returns {string}
 */
function contents (item) {
  const fields = Object.entries(item.fields)
    .filter(([, value]) => value !== undefined && value !== false && !(isStringArray(value) && !value.length))
    .map(([key, value]) => `<dt>${key === 'links' ? icon('link') : ''}${label(key)}</dt><dd>${show(value, undefined, key === 'description' || key === 'acceptance_criteria')}</dd>`);
  if (!fields.length) return '';
  return `<dl>${fields.join('')}</dl>`;
}

/**
 * @param {Change} change
 * @returns {string}
 */
function indicator ({ after, before }) {
  const state = (after ?? before)?.state;
  if (!after && !before?.unlinked) return 'removed';
  if (state === 'ready') return 'ready';
  if (state === 'blocked') return 'blocked';
  if (state === 'needs attention') return 'attention';
  if (state === 'completed' || state === 'checked') return 'done';
  return 'open';
}

/**
 * @param {Change} change
 * @param {Revisions} refs
 * @param {TaskIndex} [tasks]
 * @param {{anchor:string, heading:'h2'|'h3'}} [fold] For a row in a multi-change report.
 * @returns {string}
 */
function row (change, refs, tasks, fold) {
  const { after, before } = change;
  const item = after ?? before;
  if (!item) return '';
  let state = text(item.state);
  if (before && after) {
    state = before.state === after.state ? `Still ${state}` : `${text(before.state)} → ${state}`;
  } else if (!item.unlinked) {
    state = after ? `Added · ${state}` : `Removed from plan · was ${state}`;
  }
  const { status } = item.fields;
  const recorded = tasks && before && after && status === before.fields['status'] && status !== item.state
    ? `<span>Recorded status · ${show(status)}</span>`
    : '';
  const context = tasks ? `<code>${text(item.context)}</code>` : text(item.context);
  const trail = item.headings?.map((heading, i) => `<li>${i ? icon('branch') : ''}${text(heading)}</li>`).join('');
  const previous = before && before.title !== item.title ? `<p>Previous title · ${prose(before.title)}</p>` : '';
  const details = before && after ? differences(before, after, tasks) : contents(item);
  const warning = !after && !item.unlinked
    ? `<p>${tasks ? 'This ID is absent at the head.' : 'The item may have moved or been rewritten.'} Removal does not establish completion.</p>`
    : '';
  const file = sources(change, refs);
  const statusLabel = `<strong><i class="status ${indicator(change)}" aria-hidden="true"></i>${state}</strong>`;
  const path = trail ? `<div class="trail"><small>Roadmap section</small><ol>${trail}</ol></div>` : '';
  const type = tasks ? 'task' : 'roadmap';
  if (fold) {
    const { anchor, heading } = fold;
    const location = tasks ? context : `<code>${text(item.at.file)}${item.at.line ? `:${item.at.line}` : ''}</code>`;
    const count = tasks?.get(item.context)?.unblocked.size;
    const impact = count ? `<span class="impact">${icon('unlocked')}Helped unblock ${total(count, 'task')}</span>` : '';
    // A fragment inside the disclosure makes the browser reveal both folds,
    // including when the link comes from a different task's readiness reason.
    return `<article class="${type}"><details class="change">
      <summary><${heading}>${icon('chevron')}<span id="${anchor}-title" dir="auto">${prose(item.title)}</span>${statusLabel}<small>${location}${impact}</small></${heading}></summary>
      <div class="evidence" id="${anchor}" role="group" aria-labelledby="${anchor}-title" tabindex="-1">${recorded ? `<div class="record">${recorded}</div>` : ''}
        ${!tasks && context ? `<p>${context}</p>` : ''}${path}${previous}${warning}${file}${details}</div>
    </details></article>`;
  }
  const heading = item.unlinked ? 'h3' : 'h2';
  const sign = item.unlinked || (before && after) ? '' : (after ? '+' : '−');
  const gutter = !tasks && sign ? `<span class="gutter" aria-hidden="true">${item.at.line ?? ''} <b>${sign}</b></span>` : '';
  return `<article class="${type}">
    <div class="record">${statusLabel}
      ${context ? `<span>${context}</span>` : ''}${recorded}
      ${path}</div>
    <div class="content">${tasks ? '' : file}
      <div class="entry" data-sign="${sign}">${gutter}<${heading} dir="auto">${prose(item.title)}</${heading}></div>
      ${previous}${warning}${tasks ? file : ''}${details}</div></article>`;
}

/**
 * @param {number} count
 * @param {string} noun
 * @returns {string}
 */
function total (count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * @param {Report} report
 * @param {Revisions} refs
 * @returns {{ title:string, body:string, nav?:string }}
 */
function review ({ problems, roadmap, tasks }, refs) {
  if (problems.length) {
    return {
      title: 'Comparison unavailable',
      body: `<aside><h2>Check the sources</h2>At least one revision could not be read completely. Changes are withheld.
      ${show(problems)}<p>Run <code>diarie validate</code> on the affected revision and check the linked paths.</p></aside>`,
    };
  }
  if (!tasks.length && !roadmap.length) return { title: 'No plan changes detected', body: '' };
  const index = indexTasks(tasks);

  // Put regressions ahead of newly available work. An addition or a
  // disappearance alone cannot establish a transition.
  const groups = Map.groupBy(tasks, ({ after, before }) => {
    if (!before || !after) return 'other';
    if (before.state === after.state) return after.state === 'blocked' ? 'still blocked' : 'other';
    return after.state;
  });
  const ordinary = roadmap.filter(change => !(change.before ?? change.after)?.unlinked);
  const scope = roadmap.filter(change => (change.before ?? change.after)?.unlinked);
  const paths = Map.groupBy(scope, ({ after, before }) => (after ?? before)?.at.file);
  const entries = tasks.length + ordinary.length + paths.size;
  const compact = entries > 8;
  let roadmapNumber = 0;
  /** @type {{ title:string, symbol:keyof typeof icons, body:string, links:string, note:string }[]} */
  const parts = [];
  /**
   * @param {string} title
   * @param {keyof typeof icons} symbol
   * @param {Change[]} items
   * @param {TaskIndex} [lookup]
   */
  function group (title, symbol, items, lookup) {
    /** @type {string[]} */
    const links = [];
    const titles = Map.groupBy(items, item => (item.after ?? item.before)?.title);
    const body = items.map(item => {
      const entry = item.after ?? item.before;
      if (!entry) return '';
      if (entries === 1) return row(item, refs, lookup);
      const anchor = lookup?.get(entry.context)?.anchor ?? `item-${++roadmapNumber}`;
      const location = lookup ? entry.context : `${entry.at.file}${entry.at.line ? `:${entry.at.line}` : ''}`;
      const hint = titles.get(entry.title)?.length === 1 ? '' : `<code class="hint">${text(location)}</code> `;
      links.push(`<a href="#${anchor}"><i class="status ${indicator(item)}" aria-hidden="true"></i><span>${hint}<bdi>${prose(entry.title)}</bdi></span></a>`);
      return row(item, refs, lookup, { anchor, heading: entries === items.length ? 'h2' : 'h3' });
    }).join('');
    const actions = Map.groupBy(items, ({ after, before }) => before ? (after ? 'revised' : 'removed') : 'added');
    const note = symbol === 'file' || (items.length > 1 && symbol === 'tasks')
      ? [...actions].map(([action, changes]) => `${changes.length} ${action}`).join(' · ')
      : '';
    parts.push({ body, title, symbol, links: links.join(''), note });
  }
  const transitions = /** @type {const} */ ([
    ['needs attention', 'now requiring attention', 'attention'], ['blocked', 'became blocked', 'locked'],
    ['ready', 'became ready', 'unlocked'], ['completed', 'marked completed', 'completed'], ['still blocked', 'still blocked', 'locked'],
  ]);
  for (const [state, phrase, symbol] of transitions) {
    const items = groups.get(state);
    if (!items) continue;
    groups.delete(state);
    group(`${total(items.length, 'task')} ${phrase}`, symbol, items, index);
  }
  // File names are project input. Only use escaped paths in the headings and index.
  const files = Map.groupBy(ordinary, item => (item.after ?? item.before)?.at.file ?? '');
  const byFile = compact && files.size > 1;
  for (const { items, lookup, name } of [
    { items: [...groups.values()].flat(), name: 'task', lookup: index },
    { items: byFile ? [] : ordinary, name: 'roadmap item', lookup: undefined },
  ]) {
    if (!items.length) continue;
    const first = items[0];
    const action = first?.before ? (first.after ? 'revised' : 'removed from plan') : 'added';
    group(`${total(items.length, name)} ${items.length === 1 ? action : 'changed'}`, lookup ? 'tasks' : 'file', items, lookup);
  }
  if (byFile) {
    for (const [file, items] of files) group(`<code>${text(file)}</code>`, 'file', items);
  }
  if (paths.size) {
    const coverage = [...paths.values()].map(items => coverageChange(items, refs, entries > paths.size)).join('');
    const added = [...paths.values()].filter(items => items[0]?.after).length;
    const note = [added && `${added} newly linked`, paths.size > added && `${paths.size - added} no longer linked`].filter(Boolean).join(' · ');
    parts.push({ title: `${total(paths.size, 'linked path')} changed`, symbol: 'link', body: coverage, links: '', note });
  }
  const counts = [
    tasks.length && total(tasks.length, 'task'),
    ordinary.length && total(ordinary.length, 'roadmap item'),
    paths.size && total(paths.size, 'linked path'),
  ].filter(Boolean);
  const grouped = parts.length > 1;
  const title = grouped
    ? counts.join(' · ') + (counts.length === 1 ? ' changed' : '')
    : parts[0]?.title ?? 'Plan changes';
  const links = parts.map((part, i) => `<div>${grouped ? `<a class="outcome" href="#group-${i + 1}">${part.title}</a>` : ''}${part.links}</div>`);
  const nav = entries > 1 && (grouped || parts[0]?.links)
    ? `<nav aria-label="Changes"><details><summary>Jump to a change</summary><div class="index">${links.join('')}</div></details></nav>`
    : '';
  const body = parts.map((part, i) => {
    if (!grouped) return part.body;
    const note = part.note ? `<small>${part.note}</small>` : '';
    return `<details class="chapter"${compact ? '' : ' open'}>
      <summary><h2>${icon(part.symbol)}<span id="group-${i + 1}-title">${part.title}</span>${note}${icon('chevron')}</h2></summary>
      <div id="group-${i + 1}" role="group" aria-labelledby="group-${i + 1}-title" tabindex="-1">${part.body}</div></details>`;
  }).join('');
  return { title, nav, body };
}

/**
 * @param {Change[]} group
 * @param {Revisions} refs
 * @param {boolean} nested
 * @returns {string}
 */
function coverageChange (group, refs, nested) {
  const item = group[0]?.after ?? group[0]?.before;
  if (!item?.unlinked) return '';
  const added = Boolean(group[0]?.after);
  const url = refs.repo && `https://github.com/${refs.repo}/blob/${added ? refs.head : refs.base}`;
  const heading = nested ? 'h3' : 'h2';
  return `<section><${heading}>${added ? 'Newly linked' : 'No longer linked'} · <code>${text(item.at.file)}</code></${heading}>
    <p>${total(group.length, 'item')} ${added ? 'entered' : 'left'} the comparison.
    ${added ? '' : 'This does not establish deletion or completion.'}</p>
    ${source(item.unlinked, added ? 'New link' : 'Previous link', url)}
    <details><summary>Show ${total(group.length, 'item')} at this path</summary>${group.map(change => row(change, refs)).join('')}</details></section>`;
}

/**
 * @param {Report} report
 * @param {Revisions} refs
 * @returns {string}
 */
export function render (report, refs) {
  const { base, head, repo } = refs;
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Invalid repository');
  if (![base, head].every(sha => /^[a-f\d]{40}$/.test(sha))) throw new Error('Expected full commit IDs');
  const { body, nav = '', title } = review(report, refs);
  const range = `${icon('compare')}Merge base <code>${base.slice(0, 9)}</code> → Head <code>${head.slice(0, 9)}</code>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<title>${title} · ${text(repo)} ${head.slice(0, 9)} · diarie</title><style>${css}</style></head>
<body><header><div class="bar"><div class="brand">${lockup}</div>
${repo ? `<div class="repo">${icon('repo')}${text(repo)}</div>` : ''}
<div class="revision">${repo ? `<a href="https://github.com/${repo}/compare/${base}...${head}">${range}</a>` : range}</div>
${appearance}</div></header>
<main><div class="lead"><h1>${title}</h1>${layout}${nav}</div>
<div class="changes">${body}</div>
<footer>Built-in Diarium and linked roadmaps only. Project extensions are off.
<details><summary>How to read this comparison</summary>
<p>Tasks match by qualified ID. Search the task file for the part after the slash.
Readiness is computed from the plan. A change to a prerequisite or child can affect an untouched task.</p>
<p>Checklist items match by file, headings and title. Marked lines outside the checkbox count match separately by file and title.
A removal can mean an edit, move or lost link. It does not establish completion.</p></details></footer>
</main></body></html>\n`;
}
