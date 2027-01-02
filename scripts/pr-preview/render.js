import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { plainText } from '../../lib/utils/plain-text.js';

/** @import { Change, Entry, Report } from './compare.js' */
/** @typedef {{ repo:string, base:string, head:string }} Revisions */

const css = readFileSync(new URL('style.css', import.meta.url), 'utf8');
const mark = readFileSync(new URL('../../brand/diarie-mark.svg', import.meta.url), 'utf8');

/**
 * @param {string} value
 * @returns {string}
 */
function text (value) {
  return plainText(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/**
 * @param {Entry} entry
 * @param {string} url
 * @returns {string}
 */
function source ({ at: { file, line } }, url) {
  if (!file) return '';
  const label = text(file) + (line ? `:${line}` : '');
  const path = file.split('/').map(segment => encodeURIComponent(segment)).join('/');
  return url ? `<a href="${url}/${path}${line ? `#L${line}` : ''}">${label}</a>` : label;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function show (value) {
  if (value === undefined) return '—';
  if (Array.isArray(value)) {
    /** @type {unknown[]} */
    const items = value;
    return items.length ? `<ul>${items.map(item => `<li>${text(String(item))}</li>`).join('')}</ul>` : 'None';
  }
  return text(String(value));
}

/**
 * @param {Change} change
 * @param {Revisions} refs
 * @returns {string}
 */
function row ({ after, before }, { base, head, repo }) {
  const item = after ?? before;
  if (!item) return '';
  const from = before && source(before, repo && `https://github.com/${repo}/blob/${base}`);
  const to = after && source(after, repo && `https://github.com/${repo}/blob/${head}`);
  const links = [from && (to ? 'Before · ' : '') + from, to && (from ? 'After · ' : '') + to].filter(Boolean).join(' &nbsp; ');
  const action = !before ? 'Added' : (!after ? 'Removed' : 'Changed');
  const state = before && after && before.state !== after.state
    ? `${text(before.state)} → ${text(after.state)}`
    : text(item.state);
  let details = '';
  if (before && after) {
    const fields = new Set([...Object.keys(before.fields), ...Object.keys(after.fields)]);
    /** @type {string[]} */
    const differences = [];
    for (const key of fields) {
      const left = before.fields[key];
      const right = after.fields[key];
      if (isDeepStrictEqual(left, right)) continue;
      differences.push(`<dt>${text(key.replaceAll('_', ' '))}</dt><dd><div>${show(left)}</div><div>${show(right)}</div></dd>`);
    }
    if (differences.length) {
      details = `<details open><summary>${differences.length} field${differences.length === 1 ? '' : 's'} changed</summary>
        <dl>${differences.join('')}</dl></details>`;
    }
  } else if (item.fields['status']) {
    const fields = Object.entries(item.fields)
      .filter(([, value]) => value !== undefined && !(Array.isArray(value) && !value.length))
      .map(([key, value]) => `<dt>${text(key.replaceAll('_', ' '))}</dt><dd>${show(value)}</dd>`);
    details = `<details><summary>Task details</summary><dl>${fields.join('')}</dl></details>`;
  }
  const old = before && before.title !== item.title ? `<p><del>${text(before.title)}</del></p>` : '';
  return `<article><div class="line"><strong class="${action}">${action}</strong><b>${state}</b></div>
    <small>${text(item.context)}</small>${old}<h3>${text(item.title)}</h3>${details}
    <footer>${links}</footer></article>`;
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
  const sections = /** @type {const} */ ([['Diarium tasks', report.tasks], ['Roadmap items', report.roadmap]]);
  const count = report.tasks.length + report.roadmap.length;
  const title = report.problems.length ? 'Comparison unavailable' : (count ? `${count} plan change${count === 1 ? '' : 's'}` : 'No plan changes detected');
  const content = report.problems.length
    ? `<aside><h2>Check the sources</h2>At least one revision could not be read completely. Changes are withheld.${show(report.problems)}</aside>`
    : sections.map(([name, changes]) => `<section><h2>${name} <span>${changes.length}</span></h2>
      ${changes.length ? changes.map(change => row(change, refs)).join('') : '<p>No changes detected.</p>'}</section>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Diarie · ${title}</title><style>${css}</style></head>
<body><main><header><div class="line">${mark} Diarie <small>Pull request preview</small></div>
<h1>${title}</h1><code>${text(repo)} &nbsp; ${base.slice(0, 9)} → ${head.slice(0, 9)}</code></header>
${content}
<footer>Merge base → PR head · Built-in Diarium and linked roadmaps only. Project extensions are off.
Tasks match by qualified ID. Checklist items match by file, headings and title.
A removal can mean an edit, move or lost link. It does not establish completion.</footer>
</main></body></html>\n`;
}
