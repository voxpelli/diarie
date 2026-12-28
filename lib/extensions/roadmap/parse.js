import { toString } from 'mdast-util-to-string';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

/** @typedef {import('../../extensions.js').ChecklistItem} ChecklistItem */

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter);
const issuePattern = /(?<![\w/])(?:[\w.-]+\/[\w.-]+)?#\d+\b/g;

/**
 * @param {import('mdast').Paragraph[]} paragraphs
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
 * @param {string} file
 * @param {string} markdown
 * @returns {{items:ChecklistItem[],links:string[]}}
 */
export function parseRoadmap (file, markdown) {
  const tree = parser.parse(markdown);
  /** @type {Map<string,string>} */
  const definitions = new Map();
  visit(tree, node => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  });

  /** @type {Array<{depth:number,title:string}>} */
  const headings = [];
  /** @type {ChecklistItem[]} */
  const items = [];
  for (const block of tree.children) {
    if (block.type === 'heading') {
      while ((headings.at(-1)?.depth ?? 0) >= block.depth) headings.pop();
      headings.push({ depth: block.depth, title: toString(block) });
    }

    visit(block, node => {
      if (!node.position || node.type !== 'listItem' || typeof node.checked !== 'boolean') return;
      const paragraphs = node.children.filter(child => child.type === 'paragraph');
      items.push({
        title: toString(paragraphs[0] ?? []).replaceAll(/\s+/g, ' ').trim(),
        checked: node.checked,
        headings: headings.map(heading => heading.title),
        source: { file, line: node.position.start.line },
        ...references(paragraphs, definitions),
      });
    });
  }
  /** @type {string[]} */
  const links = [];
  visit(tree, node => {
    if (node.type === 'link') links.push(node.url);
    if (node.type === 'linkReference') {
      const url = definitions.get(node.identifier);
      if (url !== undefined) links.push(url);
    }
  });
  return { items, links };
}
