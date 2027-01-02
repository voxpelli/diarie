import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { isStringArray } from '@voxpelli/typed-utils';

import { plainText } from '../../lib/utils/plain-text.js';

/** @import { Change, Entry, Report } from './compare.js' */
/** @typedef {{ repo:string, base:string, head:string }} Revisions */
/** @typedef {Map<string, { anchor:string, change:Change }>} TaskIndex */

const css = readFileSync(new URL('style.css', import.meta.url), 'utf8');
const mark = readFileSync(new URL('../../brand/diarie-mark.svg', import.meta.url), 'utf8').replace('role="img"', 'aria-hidden="true"');

// Native radio controls work in the sandbox without script or storage access.
const appearance = `<fieldset aria-label="Color theme">
  <label title="Follow system theme"><input type="radio" name="theme" value="system" aria-label="System" checked>
    <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8"/></svg></label>
  <label title="Light theme"><input type="radio" name="theme" value="light" aria-label="Light">
    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></label>
  <label title="Dark theme"><input type="radio" name="theme" value="dark" aria-label="Dark">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/></svg></label>
</fieldset>`;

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
 * @returns {string}
 */
function source ({ file, line }, label, url) {
  if (!file) return '';
  const citation = `${label} · <code>${text(file)}${line ? `:${line}` : ''}</code>`;
  const path = file.split('/').map(segment => encodeURIComponent(segment)).join('/');
  return url ? `<a href="${url}/${path}${line ? `#L${line}` : ''}">${citation}</a>` : `<span>${citation}</span>`;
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
  ['blockers', 'Blocking prerequisites'], ['children', 'Blocking children'],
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
 * @param {Entry} before
 * @param {Entry} after
 * @param {TaskIndex} [tasks]
 * @returns {string}
 */
function differences (before, after, tasks) {
  const keys = new Set([...Object.keys(before.fields), ...Object.keys(after.fields)]);
  /** @type {string[]} */
  const fields = [];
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
 * @param {boolean} task
 * @returns {string}
 */
function contents (item, task) {
  const fields = Object.entries(item.fields)
    .filter(([, value]) => value !== undefined && value !== false && !(isStringArray(value) && !value.length))
    .map(([key, value]) => `<dt>${label(key)}</dt><dd>${show(value, undefined, key === 'description' || key === 'acceptance_criteria')}</dd>`);
  if (!fields.length) return '';
  const list = `<dl>${fields.join('')}</dl>`;
  return task ? `<details><summary>Task details</summary>${list}</details>` : list;
}

/**
 * @param {Change} change
 * @param {Revisions} refs
 * @param {TaskIndex} [tasks]
 * @returns {string}
 */
function row ({ after, before }, { base, head, repo }, tasks) {
  const item = after ?? before;
  if (!item) return '';
  const anchor = tasks?.get(item.context)?.anchor;
  const from = repo && `https://github.com/${repo}/blob/${base}`;
  const to = repo && `https://github.com/${repo}/blob/${head}`;
  const links = (before ? source(before.at, 'Before', from) : '') + (after ? source(after.at, 'After', to) : '');
  let state = text(item.state);
  if (before && after) {
    state = before.state === after.state ? `Still ${state}` : `${text(before.state)} → ${state}`;
  } else if (!item.unlinked) {
    state = after ? `Added · ${state}` : `Removed from plan · was ${state}`;
  }
  const { status } = item.fields;
  const recorded = tasks && before && after && status === before.fields['status'] && status !== item.state
    ? `<div>Recorded status · ${show(status)}</div>`
    : '';
  const context = tasks ? `<code>${text(item.context)}</code>` : text(item.context);
  const previous = before && before.title !== item.title ? `<p>Previous title · ${prose(before.title)}</p>` : '';
  const details = before && after ? differences(before, after, tasks) : contents(item, Boolean(tasks));
  const warning = !after && !item.unlinked
    ? `<p>${tasks ? 'This ID is absent at the head.' : 'The item may have moved or been rewritten.'} Removal does not establish completion.</p>`
    : '';
  const heading = item.unlinked ? 'h3' : 'h2';
  return `<article${anchor ? ` id="${anchor}"` : ''}>
    <div class="record"><strong${after?.state === 'ready' ? ' class="ready"' : ''}>${state}</strong>
    ${context ? `<div>${context}</div>` : ''}${recorded}</div>
    <div class="entry"><${heading}>${prose(item.title)}</${heading}>${previous}${warning}</div>
    <div class="sources">${links}</div>
    <div class="fields">${details}</div></article>`;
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
  /** @type {TaskIndex} */
  const index = new Map();
  for (const [i, change] of tasks.entries()) {
    const task = change.after ?? change.before;
    if (task) index.set(task.context, { anchor: `task-${i + 1}`, change });
  }

  // Put regressions ahead of newly available work. An addition or a
  // disappearance alone cannot establish a transition.
  const groups = Map.groupBy(tasks, ({ after, before }) => {
    if (!before || !after) return 'other';
    if (before.state === after.state) return after.state === 'blocked' ? 'still blocked' : 'other';
    return after.state;
  });
  /** @type {{ title:string, body:string }[]} */
  const parts = [];
  const transitions = /** @type {const} */ ([
    ['needs attention', 'now requiring attention'], ['blocked', 'became blocked'],
    ['ready', 'became ready'], ['completed', 'marked completed'], ['still blocked', 'still blocked'],
  ]);
  for (const [state, phrase] of transitions) {
    const items = groups.get(state);
    if (!items) continue;
    groups.delete(state);
    parts.push({ title: `${total(items.length, 'task')} ${phrase}`, body: items.map(item => row(item, refs, index)).join('') });
  }
  const ordinary = roadmap.filter(change => !(change.before ?? change.after)?.unlinked);
  for (const { items, lookup, name } of [
    { items: [...groups.values()].flat(), name: 'task', lookup: index },
    { items: ordinary, name: 'roadmap item', lookup: undefined },
  ]) {
    if (!items.length) continue;
    const first = items[0];
    const action = first?.before ? (first.after ? 'revised' : 'removed from plan') : 'added';
    parts.push({
      title: `${total(items.length, name)} ${items.length === 1 ? action : 'changed'}`,
      body: items.map(item => row(item, refs, lookup)).join(''),
    });
  }
  const scope = roadmap.filter(change => (change.before ?? change.after)?.unlinked);
  const paths = Map.groupBy(scope, ({ after, before }) => (after ?? before)?.at.file);
  if (paths.size) {
    const coverage = [...paths.values()].map(group => coverageChange(group, refs)).join('');
    parts.push({ title: `${total(paths.size, 'linked path')} changed`, body: coverage });
  }
  const links = parts.slice(1).map(({ title }, i) => `<a href="#group-${i + 2}">${title}</a>`);
  return {
    title: parts[0]?.title ?? 'Plan changes',
    nav: links.length ? `<nav aria-label="Other changes">${links.join('')}</nav>` : '',
    body: parts.map(({ body, title }, i) => `<div id="group-${i + 1}" role="group" aria-label="${title}">${body}</div>`).join(''),
  };
}

/**
 * @param {Change[]} group
 * @param {Revisions} refs
 * @returns {string}
 */
function coverageChange (group, refs) {
  const item = group[0]?.after ?? group[0]?.before;
  if (!item?.unlinked) return '';
  const added = Boolean(group[0]?.after);
  const url = refs.repo && `https://github.com/${refs.repo}/blob/${added ? refs.head : refs.base}`;
  return `<section><h2>${added ? 'Newly linked' : 'No longer linked'} · <code>${text(item.at.file)}</code></h2>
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
  const range = `Merge base <code>${base.slice(0, 9)}</code> → Head <code>${head.slice(0, 9)}</code>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${title} · ${text(repo)} ${head.slice(0, 9)} · diarie</title><style>${css}</style></head>
<body><header><div class="bar"><div class="brand">${mark}diarie</div>
<div class="revision">${repo ? `<span>${text(repo)}</span><a href="https://github.com/${repo}/compare/${base}...${head}">${range}</a>` : range}</div>
${appearance}</div></header>
<main><div class="lead"><h1>${title}</h1>${nav}</div>${body}
<footer>Built-in Diarium and linked roadmaps only. Project extensions are off.
<details><summary>How to read this comparison</summary>
<p>Tasks match by qualified ID. Search the task file for the part after the slash.
Readiness is computed from the plan. A change to a prerequisite or child can affect an untouched task.</p>
<p>Checklist items match by file, headings and title. Marked lines outside the checkbox count match separately by file and title.
A removal can mean an edit, move or lost link. It does not establish completion.</p></details></footer>
</main></body></html>\n`;
}
