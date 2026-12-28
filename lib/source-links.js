import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

/**
 * @param {string} root
 * @param {{ file: string, line: number }} source
 * @returns {string}
 */
function sourceLink (root, source) {
  const path = resolve(root, source.file);
  const target = 'vscode://file' + pathToFileURL(path).pathname + ':' + source.line;
  const label = stripVTControlCharacters(source.file) + ':' + source.line;
  if (!process.stdout.isTTY) return label;
  return `\u001B]8;;${target}\u0007${label}\u001B]8;;\u0007`;
}

/**
 * @param {string} root
 * @param {import('./extensions.js').ChecklistItem} item
 * @returns {string}
 */
export function checklistLine (root, item) {
  const condition = item.reminder?.condition;
  const title = item.reminder ? `${item.reminder.term} ${item.title}${condition ? ` [${condition}]` : ''}` : item.title;
  const section = item.headings.length ? ` (${item.headings.join(' / ')})` : '';
  return stripVTControlCharacters(`[${item.checked ? 'x' : ' '}] ${title}${section}`) + ' — ' + sourceLink(root, item.source);
}

/**
 * @param {string} root
 * @param {import('./extensions.js').Contribution[]} contributions
 * @returns {string[]}
 */
export function contributionLines (root, contributions) {
  const lines = [];
  for (const entry of contributions) {
    if (entry.error !== undefined) {
      lines.push(stripVTControlCharacters(`${entry.name} unavailable — ${entry.error}`));
      continue;
    }
    for (const message of entry.messages ?? []) lines.push(stripVTControlCharacters(message));
    if (entry.due) {
      lines.push(`Due in ${entry.name} (${entry.due.length})`);
      for (const item of entry.due) {
        const condition = item.condition ? ` [${item.condition}]` : '';
        const text = stripVTControlCharacters(`${item.term}${condition} ${item.title}`);
        lines.push(`${text} — ${sourceLink(root, item.source)}`);
      }
    }
  }
  return lines;
}
