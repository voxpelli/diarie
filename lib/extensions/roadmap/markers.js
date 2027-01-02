/** @import { Paragraph, TableCell } from 'mdast' */
/** @import { RoadmapSettings } from './index.js' */

// Reserve GFM checkboxes. A project may use a single letter like [R]
// deliberately, but treating every [A] as a status would capture citations.
const symbol = /^\[(?![[\]])[\p{P}\p{S}]\]$/u;

/** @typedef {NonNullable<RoadmapSettings['markerLabels']>} MarkerLabels */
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
 * @param {string[]} markers
 * @returns {string|undefined}
 */
export function describeMarkers (markers) {
  if (!markers.length) return;
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const marker of markers) counts.set(marker, (counts.get(marker) ?? 0) + 1);
  const examples = [...counts].slice(0, 4).map(([label, count]) => `${count} × ${label}`);
  if (counts.size > examples.length) examples.push(`${counts.size - examples.length} more kinds`);
  return `Outside the checkbox count — ${examples.join(', ')}.`;
}
