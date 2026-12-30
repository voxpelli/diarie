import { z } from 'zod';

/** @import { Paragraph, TableCell } from 'mdast' */

// Reserve GFM checkboxes. A project may use a single letter like [R]
// deliberately, but treating every [A] as a status would capture citations.
const symbol = /^\[(?![[\]])[\p{P}\p{S}]\]$/u;
const custom = /^\[(?![xX[\]])[\p{L}\p{P}\p{S}]\]$/u;

export const markerLabels = z.record(
  z.string().regex(custom, 'Use one symbol or letter in brackets, such as [~]. GFM checkboxes are reserved.'),
  z.union([z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u), z.literal(false)])
);

/** @typedef {z.infer<typeof markerLabels>} MarkerLabels */
/** @typedef {{file:string,line:number,marker:string,title:string,label:string,origin:'default'|'configured'}} MarkedItem */

/**
 * @param {string} value
 * @param {MarkerLabels} labels
 * @returns {boolean}
 */
export function isMarker (value, labels) {
  return /^\[[ x]\]$/iu.test(value) || symbol.test(value) || Object.hasOwn(labels, value);
}

/**
 * Check the source too. Markdown strips escapes, resolves entities and
 * splits the text at emphasis, so the first node alone is ambiguous.
 *
 * @param {Paragraph|TableCell} node
 * @param {string} markdown
 * @param {MarkerLabels} labels
 * @returns {string|undefined}
 */
export function leadingMarker (node, markdown, labels) {
  const first = node.children[0];
  const offset = first?.position?.start.offset;
  if (first?.type !== 'text' || offset === undefined) return;
  const marker = /^\[.\]/u.exec(first.value)?.[0];
  if (!marker || !isMarker(marker, labels) || !markdown.startsWith(marker, offset)) return;
  const next = markdown[offset + marker.length];
  if (!next || /\s/u.test(next) || (node.type === 'tableCell' && next === '|')) return marker;
}

/**
 * @param {MarkedItem[]} items
 * @returns {string[]}
 */
export function describeMarkers (items) {
  /** @type {Map<string, {count:number,label:string,origin:string}>} */
  const groups = new Map();
  for (const { label, marker, origin } of items) {
    const group = groups.get(marker);
    if (group) group.count++;
    else groups.set(marker, { count: 1, label, origin });
  }
  return [...groups].map(([marker, { count, label, origin }]) => {
    const source = origin === 'default' ? 'Diarie default, check the local legend' : 'configured';
    return `${count} × ${marker} “${label}” (${source}) outside the checkbox count.`;
  });
}
