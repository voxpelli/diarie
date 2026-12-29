import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { plainText } from './utils/plain-text.js';

/** @import { Coverage } from './extensions-contract-types.d.ts' */
/** @import { Doubt, Evidence } from './evidence.js' */
/** @import { ChecklistItem, Contribution } from './extensions.js' */

/**
 * @param {string} root
 * @param {{ file: string, line?: number }} source
 * @returns {string}
 */
export function sourceLink (root, source) {
  const path = resolve(root, source.file);
  const line = source.line === undefined ? '' : `:${source.line}`;
  const target = 'vscode://file' + pathToFileURL(path).pathname + line;
  const label = plainText(source.file) + line;
  if (!process.stdout.isTTY) return label;
  return `\u001B]8;;${target}\u0007${label}\u001B]8;;\u0007`;
}

/**
 * @param {string} root
 * @param {ChecklistItem} item
 * @returns {string}
 */
function checklistLine (root, item) {
  const condition = item.reminder?.condition;
  const title = item.reminder ? `${item.reminder.term} ${item.title}${condition ? ` [${condition}]` : ''}` : item.title;
  return plainText(`  [${item.checked ? 'x' : ' '}] ${title}`) + ' — ' + sourceLink(root, item.source);
}

/**
 * @param {string} root
 * @param {ChecklistItem[]} items
 * @returns {string[]}
 */
export function checklistLines (root, items) {
  /** @type {string[]} */
  const lines = [];
  /** @type {string|undefined} */
  let previous;
  for (const item of items) {
    const { headings, reminder, source } = item;
    const key = JSON.stringify([reminder ? undefined : source.file, headings]);
    if (key !== previous) {
      const section = headings.join(' / ');
      const heading = reminder ? section : [source.file, section].filter(Boolean).join(' — ');
      if (lines.length) lines.push('');
      lines.push(plainText(heading));
      previous = key;
    }
    lines.push(checklistLine(root, item));
  }
  return lines;
}

/**
 * Say on stdout that an answer is missing something. The text twin of `coverage` in `--json`.
 *
 * @param {readonly Coverage[]} coverage
 * @returns {string[]}
 */
export function incompleteLines (coverage) {
  return coverage.flatMap(entry => entry.state === 'complete'
    ? []
    : [plainText(`Incomplete (${entry.state}) — ${entry.scope}: ${entry.reason}`)]);
}

/** A code base can have hundreds, and they must not bury the work itself. */
const REMINDERS_SHOWN = 10;

/**
 * @param {string} root
 * @param {Contribution[]} contributions
 * @returns {string[]}
 */
export function contributionLines (root, contributions) {
  /** @type {string[]} */
  const lines = [];
  for (const entry of contributions) {
    if (entry.error !== undefined) {
      lines.push(plainText(`${entry.name} unavailable — ${entry.error}`));
      continue;
    }
    lines.push(...incompleteLines(entry.coverage ?? []));
    for (const message of entry.messages ?? []) lines.push(plainText(message));
    if (entry.reminders?.length) {
      lines.push(`Reminders from ${entry.name} (${entry.reminders.length})`);
      const shown = entry.reminders.slice(0, REMINDERS_SHOWN);
      for (const item of shown) {
        const condition = item.condition ? ` [${item.condition}]` : '';
        const text = plainText(`${item.term}${condition} ${item.title}`);
        lines.push(`${text} — ${sourceLink(root, item.source)}`);
      }
      const rest = entry.reminders.length - shown.length;
      if (rest) lines.push(`and ${rest} more, in --json`);
    }
  }
  return lines;
}

/**
 * A Git hash is far longer than anyone reads. JSON has all of it.
 *
 * @param {string} revision
 * @returns {string}
 */
export function shortRevision (revision) {
  return revision.replace(/^([\da-f]{10})[\da-f]{30,}$/, '$1');
}

/**
 * Who says that a task is done, and where.
 *
 * @param {string} root
 * @param {Evidence} evidence
 * @returns {string}
 */
export function evidenceLabel (root, { at, date, from, title }) {
  const where = 'revision' in at ? ` ${shortRevision(at.revision)}` : '';
  const text = plainText(`${from}${where}${date ? ` (${date})` : ''} says it is done: ${title}`);
  if ('url' in at) return `${text} — ${plainText(at.url)}`;
  return 'file' in at ? `${text} — ${sourceLink(root, at)}` : text;
}

/**
 * @param {string} root
 * @param {Doubt[]} doubts
 * @returns {string[]}
 */
export function doubtLines (root, doubts) {
  if (!doubts.length) return [];
  return [
    `Worth checking (${doubts.length})`,
    ...doubts.flatMap(({ evidence, id, status }) =>
      evidence.map(entry => `${plainText(`  ${id} is ${status}, but `)}${evidenceLabel(root, entry)}`)),
    '  To see what to edit, run `diarie reconcile`.',
  ];
}
