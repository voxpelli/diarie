import { toString } from 'mdast-util-to-string';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter);
const issuePattern = /(?<![\w/])(?:[\w.-]+\/[\w.-]+)?#\d+\b/g;

function walk (node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function references (paragraphs, definitions) {
  const links = new Set();
  const issueRefs = new Set();
  for (const paragraph of paragraphs) {
    walk(paragraph, node => {
      if (node.type === 'link') links.add(node.url);
      if (node.type === 'linkReference' && definitions.has(node.identifier)) {
        links.add(definitions.get(node.identifier));
      }
      if (node.type === 'text') {
        for (const ref of node.value.matchAll(issuePattern)) issueRefs.add(ref[0]);
      }
    });
  }
  return { links: [...links], issueRefs: [...issueRefs] };
}

export function readRoadmap (file, markdown) {
  const tree = parser.parse(markdown);
  const definitions = new Map();
  walk(tree, node => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url);
    }
  });

  const headings = [];
  const items = [];
  for (const block of tree.children) {
    if (block.type === 'heading') {
      while (headings.at(-1)?.depth >= block.depth) headings.pop();
      headings.push({ depth: block.depth, title: toString(block) });
    }

    walk(block, node => {
      if (node.type !== 'listItem' || typeof node.checked !== 'boolean') return;
      const paragraphs = node.children.filter(child => child.type === 'paragraph');
      items.push({
        title: toString(paragraphs[0]).replaceAll(/\s+/g, ' ').trim(),
        checked: node.checked,
        headings: headings.map(heading => heading.title),
        source: { file, line: node.position.start.line },
        ...references(paragraphs, definitions),
      });
    });
  }
  return items;
}
