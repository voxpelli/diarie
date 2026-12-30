import { toString } from 'mdast-util-to-string';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import { isMarker, leadingMarker } from './markers.js';

/** @import { MarkedItem, MarkerLabels } from './markers.js' */
/** @import { Heading, Paragraph, PhrasingContent, RootContent, TableCell } from 'mdast' */
/** @import { ChecklistObservationPayload, SourceSpan } from '../../extensions-contract-types.d.ts' */

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter);
const issuePattern = /(?<![\w/])(?:[\w.-]+\/[\w.-]+)?#\d+\b/g;

/**
 * A hard break separates words and an HTML comment need not be visible.
 * Keep inline code and literal tags such as <dir> in a command intact.
 *
 * @param {Heading|Paragraph|PhrasingContent} node
 * @returns {string}
 */
function labelText (node) {
  if (node.type === 'break') return ' ';
  if (node.type === 'html' && node.value.startsWith('<!--')) return '';
  if ('children' in node) return node.children.map(child => labelText(child)).join('');
  return toString(node);
}

/**
 * @param {Paragraph[]} paragraphs
 * @param {Map<string,string>} definitions
 * @returns {{links:string[], issueRefs:string[]}}
 */
function references (paragraphs, definitions) {
  /** @type {Set<string>} */
  const links = new Set();
  /** @type {Set<string>} */
  const issueRefs = new Set();
  for (const paragraph of paragraphs) {
    visit(paragraph, node => {
      if (node.type === 'link') links.add(node.url);
      if (node.type === 'linkReference') {
        const url = definitions.get(node.identifier);
        if (url) links.add(url);
      }
      if (node.type === 'text') {
        for (const ref of node.value.matchAll(issuePattern)) issueRefs.add(ref[0]);
      }
    });
  }
  return { links: [...links], issueRefs: [...issueRefs] };
}

/**
 * @typedef {ChecklistObservationPayload & {at: SourceSpan}} ParsedItem
 * @typedef {{path:string, line:number}} Mention
 * @typedef CoverageGap
 * @property {number} line
 * @property {string} description
 * @property {string[]} [navigationLinks]
 */

/**
 * @param {Paragraph|TableCell} paragraph
 * @param {Map<string,string>} definitions
 * @returns {string[]}
 */
function navigationLinks (paragraph, definitions) {
  /** @type {string[]} */
  const links = [];
  for (const child of paragraph.children) {
    if (child.type === 'text' && !child.value.trim()) continue;
    const url = child.type === 'link' ? child.url : (child.type === 'linkReference' ? definitions.get(child.identifier) : undefined);
    if (url === undefined) return [];
    links.push(url);
  }
  return links;
}

/**
 * @param {string} file
 * @param {string} source
 * @param {boolean} [inspectCoverage]
 * @param {MarkerLabels} [labels]
 * @returns {{items:ParsedItem[],links:Array<{url:string,line:number}>,gaps:CoverageGap[],mentions:Mention[],columns:Mention[][],markers:string[],markedItems:MarkedItem[]}}
 */
export function parseRoadmap (file, source, inspectCoverage = false, labels = {}) {
  // Remark counts offsets from the first character after a byte order mark.
  const markdown = source.replace(/^\uFEFF/, '');
  const tree = parser.parse(markdown);
  /** @type {Map<string,string>} */
  const definitions = new Map();
  visit(tree, node => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  });

  /** @type {ParsedItem[]} */
  const items = [];
  /** @type {MarkedItem[]} */
  const markedItems = [];

  /** @type {WeakSet<Paragraph>} */
  const quoted = new WeakSet();

  /**
   * A heading in a quote, footnote or list item applies only inside it.
   * Keep the original boxes, including quoted examples, in document order.
   *
   * @param {RootContent[]} blocks
   * @param {Array<{depth:number,title:string}>} inherited
   * @param {string} [annotation]
   */
  function collect (blocks, inherited, annotation) {
    const headings = [...inherited];
    for (const block of blocks) {
      if (block.type === 'heading') {
        while ((headings.at(-1)?.depth ?? 0) >= block.depth) headings.pop();
        const title = labelText(block).trim();
        if (title) headings.push({ depth: block.depth, title });
        continue;
      }

      if (block.type === 'blockquote' || block.type === 'footnoteDefinition') {
        const marker = block.type === 'blockquote' ? '[quoted]' : '[footnote]';
        collect(block.children, headings, annotation ?? marker);
        continue;
      }

      if (block.type !== 'list' && block.type !== 'listItem') continue;
      if (annotation && block.type === 'listItem') {
        const first = block.children[0];
        if (first?.type === 'paragraph') quoted.add(first);
      }
      if (block.type === 'listItem' && block.position && typeof block.checked === 'boolean') {
        const paragraphs = block.children.filter(child => child.type === 'paragraph');
        // A link can be several lines below its checkbox. Stop at this
        // item's last paragraph, before any trailing child tasks.
        const { line: start } = block.position.start;
        const end = paragraphs.at(-1)?.position?.end.line ?? start;
        items.push({
          title: paragraphs[0] ? labelText(paragraphs[0]).replaceAll(/\s+/g, ' ').trim() : '',
          ...(annotation && { annotation }),
          checked: block.checked,
          headings: headings.map(heading => heading.title),
          at: { file, start, end, unit: 'line' },
          ...references(paragraphs, definitions),
        });
      }
      collect(block.children, headings, annotation);
    }
  }

  collect(tree.children, []);
  /** @type {Array<{url:string,line:number}>} */
  const links = [];
  /** @type {CoverageGap[]} */
  const gaps = [];
  /** @type {Mention[]} */
  const mentions = [];
  /** @type {Mention[][]} */
  const columns = [];
  /** @type {string[]} */
  const markers = [];
  visit(tree, (node, index, parent) => {
    if (node.type === 'link' || node.type === 'linkReference') {
      const url = node.type === 'link' ? node.url : definitions.get(node.identifier);
      if (url === undefined) return;
      const line = node.position?.start.line ?? 1;
      links.push({ url, line });
      if (inspectCoverage && !items.length && parent?.type === 'heading') {
        gaps.push({ line, description: 'links in headings of a file without checkboxes', navigationLinks: [url] });
      }
    }
    if (!node.position) return;
    const { line } = node.position.start;
    const cell = node.type === 'tableCell';
    if (cell || (node.type === 'paragraph' && parent?.type === 'listItem' && index === 0 && typeof parent.checked !== 'boolean')) {
      const marker = leadingMarker(node, markdown, labels);
      if (marker) {
        if (inspectCoverage) gaps.push({ line, description: `${cell ? 'table cells' : 'list items'} marked ${marker} outside the checklist` });
        if (cell) markers.push(`${marker} in tables`);
        else {
          const label = labels[marker] ?? (marker === '[~]' && 'in progress');
          const title = label && !quoted.has(node) && labelText(node).slice(marker.length).replaceAll(/\s+/g, ' ').trim();
          if (label && title) {
            const origin = Object.hasOwn(labels, marker) ? 'configured' : 'default';
            markedItems.push({ file, line, marker, title, label, origin });
            markers.push(`${marker} “${label}” (${origin === 'default' ? 'Diarie default' : 'configured'})`);
          } else markers.push(marker);
        }
        return;
      }
    }
    if (!inspectCoverage) return;
    switch (node.type) {
      case 'paragraph': {
        const checklist = parent?.type === 'listItem' && typeof parent.checked === 'boolean';
        if (checklist && parent.children.find(child => child.type === 'paragraph') === node) return;
        // A legend can be several lines into a paragraph. Cite the markers
        // separately so their explanation survives the cap on prose examples.
        const examples = node.children.filter(child => child.type === 'inlineCode')
          .filter(child => isMarker(child.value, labels));
        const shapes = new Set(examples.map(child => child.value));
        if (shapes.size > 1) {
          const start = examples[0]?.position?.start.line ?? line;
          gaps.push({ line: start, description: `prose about the markers ${[...shapes].join(' ')}` });
          if (start === line) break;
        }
        const first = node.children[0];
        if (index === 0 && parent?.type === 'listItem' && first?.type === 'inlineCode' && isMarker(first.value, labels)) {
          gaps.push({ line, description: `list items starting with ${first.value} in code spans` });
          break;
        }
        const description = checklist
          ? 'additional prose in checkbox items'
          : (parent?.type === 'listItem' ? 'list items without checkboxes' : 'prose outside checklist items');
        gaps.push({ line, description, navigationLinks: navigationLinks(node, definitions) });

        break;
      }
      case 'inlineCode':
        if (node.value.endsWith('/ROADMAP.md') && parent?.type !== 'link' && parent?.type !== 'linkReference') {
          mentions.push({ path: node.value, line });
        }
        break;

      case 'table': {
        gaps.push({ line, description: 'tables' });
        // A roster may give one project a different planning file. Compare
        // standalone links within a column, ignoring links in prose or status.
        /** @type {Map<number, Mention[]>} */
        const byColumn = new Map();
        for (const row of node.children) {
          for (const [col, cell] of row.children.entries()) {
            const urls = navigationLinks(cell, definitions);
            const [path] = urls;
            if (urls.length !== 1 || !path || !cell.position) continue;
            const entries = byColumn.get(col) ?? [];
            entries.push({ path, line: cell.position.start.line });
            byColumn.set(col, entries);
          }
        }
        columns.push(...byColumn.values());
        break;
      }

      case 'code':
        gaps.push({ line, description: 'code blocks' });
        break;

      case 'html': {
        // A placeholder at the start of a line can open a block even in
        // what looks like a wrapped code span, swallowing later checkboxes.
        const previous = index && parent?.children[index - 1];
        const interrupts = parent?.type === 'listItem' && typeof parent.checked === 'boolean' &&
          previous && previous.type === 'paragraph' && previous.position?.end.line === line - 1;
        const block = parent?.type === 'root' || parent?.type === 'blockquote' ||
          parent?.type === 'listItem' || parent?.type === 'footnoteDefinition';
        const description = interrupts
          ? 'HTML blocks interrupting checkbox text'
          : (block ? 'raw HTML blocks' : 'inline HTML');
        gaps.push({ line, description });
        break;
      }

      case 'yaml':
        gaps.push({ line, description: 'YAML front matter' });
        // No default
        break;
    }
  });
  return { items, links, gaps, mentions, columns, markers, markedItems };
}
