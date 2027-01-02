import { visit } from 'unist-util-visit';

import { parseMarkdown } from '../../../utils/markdown.js';

/** @import { ListItem } from 'mdast' */

/**
 * A whole fence on one physical line looks like inline code or an unclosed
 * block. Restore only those fences before identifying literal code spans.
 * A temporary CRLF takes the same two offsets as the escaped separator,
 * so even a fence after a non-ASCII prefix maps back to the original text.
 *
 * @param {string} source
 * @returns {string}
 */
function restoreFences (source) {
  if (!source.includes('~~~') && !source.includes('```')) return source;
  // First expose just the boundaries of fences in quotes and lists.
  // Expanding a literal inside physical code can end its quote or list
  // prematurely, making the real closing fence look like another opener.
  if (source.includes('\n')) {
    const parts = source.split('\\n');
    const boundaries = parts.map((part, index) => {
      if (!index) return part;
      const previous = parts[index - 1] ?? '';
      // Match a whole candidate line. A prefix alone would turn a
      // string such as "\n~~~example" into a second Markdown block.
      const boundary = /(?:^|\n)[ \t>]*(?:`{3,}|~{3,})[ \t]*$/.test(previous) ||
        /^[ \t>\d.*+)-]*(?:`{3,}|~{3,})[\w.+#-]*[ \t]*(?:\n|$)/.test(part);
      return (boundary ? '\r\n' : '\\n') + part;
    }).join('');
    if (boundaries !== source) source = restoreBlocks(source, boundaries);
  }
  return source.includes('\\n') ? restoreBlocks(source, source.replaceAll('\\n', '\r\n')) : source;
}

/**
 * @param {string} source
 * @param {string} expanded
 * @returns {string}
 */
function restoreBlocks (source, expanded) {
  let cursor = 0;
  let result = '';
  visit(parseMarkdown(expanded), 'code', node => {
    const from = node.position?.start.offset;
    const to = node.position?.end.offset;
    if (from === undefined || to === undefined) return;
    const block = source.slice(from, to);
    const opening = /^(?:`{3,}|~{3,})/.exec(block)?.[0];
    if (!opening) return;
    // A literal escape can look like the end of an indented list item.
    // Only trust the expanded view if it actually has a closing fence.
    // A block quote's markers belong to the container, outside the code.
    const closing = /\n[ \t>]*(`{3,}|~{3,})[ \t]*$/.exec(expanded.slice(from, to))?.[1];
    if (!closing?.startsWith(opening)) return;
    // Include the line boundaries so the closing fence can't swallow the
    // next paragraph and its own literal escapes.
    // The opening line can include list markers and nested quotes. Use
    // the parser's line boundary rather than guessing the container syntax.
    const newline = expanded.lastIndexOf('\n', from - 1);
    result += newline > cursor && source.startsWith('\\n', newline - 1)
      ? source.slice(cursor, newline - 1) + '\n' + source.slice(newline + 1, from)
      : source.slice(cursor, from);
    // An escaped opener indicates an encoded block. With a physical
    // opening line, preserve literals in the example and fix only its end.
    result += /^[^\n]*\\n/.test(block)
      ? block.replaceAll('\\n', '\n')
      : block.replace(/\\n([ \t>]*(?:`{3,}|~{3,})[ \t]*)$/, '\n$1');
    cursor = to;
    if (source.startsWith('\\n', cursor)) {
      result += '\n';
      cursor += 2;
    }
  });
  return result + source.slice(cursor);
}

/**
 * Some Beads exports contain literal backslash-n instead of line breaks.
 * A backslash-n in a code example, however, belongs to that example.
 *
 * @param {string} [body]
 * @returns {string}
 */
export function normalizeBody (body = '') {
  const text = body.replaceAll(/\r\n?/g, '\n');
  if (!text.includes('\\n')) return text;
  const source = restoreFences(text);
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
