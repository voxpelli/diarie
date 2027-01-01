import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { emphasis, howCommand } from './format.js';
import { locationHint } from './source-diagnostics.js';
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
  const title = [item.annotation, item.hasStrikethrough && '[strikethrough]', item.title].filter(Boolean).join(' ');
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
    const { headings, source } = item;
    const key = JSON.stringify([source.file, headings]);
    if (key !== previous) {
      const section = headings.join(' / ');
      const heading = [source.file, section].filter(Boolean).join(' — ');
      if (lines.length) lines.push('');
      lines.push(plainText(heading));
      previous = key;
    }
    lines.push(checklistLine(root, item));
  }
  return lines;
}

/**
 * A coverage note can already direct the reader to the skipped items.
 *
 * @param {string} message
 * @param {readonly Coverage[]} coverage
 * @returns {string}
 */
export function emptyChecklistHint (message, coverage) {
  if (coverage.some(entry => entry.note?.endsWith(locationHint))) return message;
  return `${message} Run ${howCommand()} to see what was left out.`;
}

/**
 * Show coverage limits and any context the source supplied about the count.
 *
 * @param {readonly Coverage[]} coverage
 * @returns {string[]}
 */
export function coverageLines (coverage) {
  /** @type {string[]} */
  const lines = [];
  for (const entry of coverage) {
    if (entry.state !== 'complete') lines.push(plainText(`Incomplete (${entry.state}) — ${entry.scope}: ${entry.reason}`));
    if (!entry.note) continue;
    const note = plainText(entry.note);
    const divider = ' — ';
    const separator = note.indexOf(divider);
    const suffix = `. ${locationHint}`;
    if (separator > 0 && note.endsWith(suffix)) {
      const title = note.slice(0, separator);
      const detail = note.slice(separator + divider.length, -suffix.length);
      lines.push('', emphasis(title), `  ${detail}`, '  ' + locationHint.replace('diarie how', howCommand()));
    } else lines.push(note);
  }
  return lines;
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
    lines.push(...coverageLines(entry.coverage ?? []));
    for (const message of entry.messages ?? []) lines.push(plainText(message));
    if (entry.reminders?.length) {
      lines.push(`Reminders from ${entry.name} (${entry.reminders.length})`);
      const shown = entry.reminders.slice(0, REMINDERS_SHOWN);
      for (const item of shown) {
        const condition = item.condition ? ` [${item.condition}]` : '';
        const marker = item.annotation ?? `${item.term}${condition}`;
        const text = plainText(`${marker} ${item.title}`);
        lines.push(`${text} — ${sourceLink(root, item.source)}`);
      }
      const rest = entry.reminders.length - shown.length;
      if (rest) lines.push(`and ${rest} more, in --json`);
    }
  }
  return lines;
}

/**
 * Use ten digits for a full hash when that is enough to identify it. Multiple
 * contributors can bring the same revision. An extension may also give just a
 * prefix. If it is itself ambiguous, show it but never suggest it as an answer.
 *
 * @param {Evidence[]} evidence
 * @returns {Map<string,string>}
 */
export function revisionNames (evidence) {
  const hashes = new Set(evidence.flatMap(({ at }) => 'revision' in at ? [at.revision.toLowerCase()] : []));
  const sorted = [...hashes].toSorted();
  /** @type {Map<string,string>} */
  const names = new Map();
  // In lexical order all revisions with the same prefix are neighbours.
  for (const [index, hash] of sorted.entries()) {
    const next = sorted[index + 1];
    if (next?.startsWith(hash)) continue;
    const short = hash.length >= 40 ? hash.slice(0, 10) : hash;
    const shared = next?.startsWith(short) || sorted[index - 1]?.startsWith(short);
    names.set(hash, shared ? hash : short);
  }
  return names;
}

/**
 * Who says that a task is done, and where.
 *
 * @param {string} root
 * @param {Evidence} evidence
 * @param {Map<string,string>} names
 * @returns {string}
 */
export function evidenceLabel (root, { at, date, from, title }, names) {
  const where = 'revision' in at ? ` ${names.get(at.revision.toLowerCase()) ?? at.revision}` : '';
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
    ...doubts.flatMap(({ evidence, id, status }) => {
      const names = revisionNames(evidence);
      return evidence.map(entry => `${plainText(`  ${id} is ${status}, but `)}${evidenceLabel(root, entry, names)}`);
    }),
    '  To see what to edit, run `diarie reconcile`.',
  ];
}
