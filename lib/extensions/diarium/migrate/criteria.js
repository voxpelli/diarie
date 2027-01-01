import { visit } from 'unist-util-visit';

import { parseMarkdown } from '../../../utils/markdown.js';

/** @import { ListItem } from 'mdast' */

/**
 * Some Beads exports contain literal backslash-n instead of line breaks.
 * A backslash-n in a code example, however, belongs to that example.
 *
 * @param {string} [body]
 * @returns {string}
 */
export function normalizeBody (body = '') {
  const source = body.replaceAll(/\r\n?/g, '\n');
  if (!source.includes('\\n')) return source;
  let start = 0;
  let result = '';
  visit(parseMarkdown(source), node => {
    if (node.type !== 'code' && node.type !== 'inlineCode') return;
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;
    if (from === undefined || to === undefined) return;
    result += source.slice(start, from).replaceAll('\\n', '\n') + source.slice(from, to);
    start = to;
  });
  return result + source.slice(start).replaceAll('\\n', '\n');
}

/**
 * Remove only the outer marker and its indentation. Keep nested lists,
 * code fences and the Markdown between them in the same criterion.
 *
 * @param {string[]} lines
 * @param {ListItem} item
 * @returns {string}
 */
function criterion (lines, item) {
  if (!item.position) throw new Error('Missing Markdown list item position');
  const { end, start } = item.position;
  const [first = '', ...rest] = lines.slice(start.line - 1, end.line);
  const marker = /^\s*(?:[-*+]|\d+[.)])(?:[ \t]{1,4}(?![ \t])|[ \t]|$)/.exec(first)?.[0] ?? '';
  const title = first.slice(marker.length).replace(/^\[[ x]\]\s+/i, '');
  return [title, ...rest.map(line => line.slice(Math.min(marker.length, line.length - line.trimStart().length)))].join('\n').trimEnd();
}

/**
 * Extract only document-level items in the first acceptance section.
 * Keep the original text of all other blocks, including example headings.
 *
 * @param {string} body
 * @returns {{ description:string, acceptanceCriteria:string[] }}
 */
export function splitBody (body) {
  const source = normalizeBody(body);
  const lines = source.split('\n');
  /** @type {string[]} */
  const acceptanceCriteria = [];
  let end = lines.length;
  /** @type {string[]} */
  const prose = [];
  let cursor = 0;
  let heading = -1;
  for (const block of parseMarkdown(source).children) {
    if (!block.position) continue;
    const start = block.position.start.line - 1;
    if (block.type === 'heading' && block.depth <= 2) {
      if (heading >= 0) {
        end = start;
        break;
      }
      if (/^\s*##\s+Acceptance Criteria\s*$/i.test(lines[start] ?? '')) {
        heading = start;
        cursor = start + 1;
      }
    }
    if (heading < 0 || block.type !== 'list') continue;
    for (const item of block.children) {
      const text = criterion(lines, item);
      if (text) acceptanceCriteria.push(text);
    }
    prose.push(lines.slice(cursor, start).join('\n'));
    cursor = block.position.end.line;
  }
  if (!acceptanceCriteria.length) return { description: source.trim(), acceptanceCriteria };
  prose.push(lines.slice(cursor, end).join('\n'));
  // When a list had a blank line on each side, keep one separator.
  let remaining = '';
  for (const part of prose) {
    if (!part.trim()) continue;
    if (remaining && !(remaining.endsWith('\n') && part.startsWith('\n'))) remaining += '\n';
    remaining += part;
  }
  return {
    description: [
      ...lines.slice(0, heading),
      ...(remaining ? [lines[heading], remaining.trimEnd(), ''] : []),
      ...lines.slice(end),
    ].join('\n').trim(),
    acceptanceCriteria,
  };
}

/**
 * The standalone field also accepts plain lines. Keep standalone code
 * examples intact and use the same list extraction as the body.
 *
 * @param {string} value
 * @returns {string[]}
 */
export function standaloneCriteria (value) {
  const source = normalizeBody(value);
  const lines = source.split('\n');
  return parseMarkdown(source).children.flatMap(block => {
    if (block.type === 'list') return block.children.map(item => criterion(lines, item));
    if (!block.position) return [];
    const text = lines.slice(block.position.start.line - 1, block.position.end.line);
    return block.type === 'paragraph' ? text.map(line => line.trim()) : [text.join('\n')];
  }).filter(Boolean);
}
