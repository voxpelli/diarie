/**
 * render-docs.js — put the repo’s own Markdown on diarie.dev.
 *
 * The pages are written by hand, except for the parts that already exist as Markdown. Those are
 * rendered here at build time, so that there is one copy of each and the site cannot drift from
 * the contract that the code is held to. Each such part looks like
 *
 *   <div class="doc" data-doc="<path from the repo root>" data-prefix="<id prefix>">…</div>
 *
 * with an optional `data-section`, the heading of the one section to take. What is inside the div
 * is a link to the document, for a page that is opened without this build.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { toString } from 'mdast-util-to-string';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';

import { MARKDOWN_PAGES } from './doc-pages.js';

/** @import { Root as HastRoot } from 'hast' */
/** @import { Root as MdastRoot } from 'mdast' */

const ROOT = new URL('../', import.meta.url);
const REPO_BLOB = 'https://tangled.org/voxpelli.com/diarie/blob/main/';

const PLACEHOLDER = /<div class="doc" data-doc="([^"]+)" data-prefix="([^"]+)"(?: data-section="([^"]+)")?>[\s\S]*?<\/div>/g;

/**
 * @param {string} text
 * @returns {string}
 */
const slug = (text) => text.toLowerCase().replaceAll(/[^a-z\d]+/g, '-').replaceAll(/^-|-$/g, '');

/**
 * Keeps one section, without its heading, or everything but the title.
 *
 * @param {MdastRoot} tree
 * @param {string | undefined} section
 * @param {string} path
 * @returns {MdastRoot}
 */
function pick (tree, section, path) {
  const { children } = tree;
  const start = children.findIndex(node => node.type === 'heading' &&
    (section === undefined ? node.depth === 1 : toString(node) === section));
  const heading = children[start];
  if (heading?.type !== 'heading') {
    throw new Error(`${path} has no heading ${section ?? 'of the first level'}`);
  }
  const length = children.slice(start + 1).findIndex(node => node.type === 'heading' && node.depth <= heading.depth);
  return { ...tree, children: children.slice(start + 1, length === -1 ? undefined : start + 1 + length) };
}

/**
 * Renders a document for the page. Headings go one level down, since the page has its own title,
 * and get IDs. Code is marked up for the colours in the page, since the site runs no script for it.
 * A link to another file in the repo becomes a link to it on Tangled.
 *
 * @param {string} markdown
 * @param {{ path: string, prefix: string, section?: string | undefined }} options
 * @returns {string}
 */
export function renderDoc (markdown, { path, prefix, section }) {
  const mdast = pick(unified().use(remarkParse).use(remarkGfm).parse(markdown), section, path);
  /** @type {HastRoot} */
  const hast = unified().use(remarkRehype).use(rehypeHighlight).runSync(mdast);

  visit(hast, 'element', node => {
    const level = /^h([1-5])$/.exec(node.tagName)?.[1];
    if (level) {
      node.tagName = `h${Number(level) + 1}`;
      node.properties['id'] = `${prefix}-${slug(toString(node))}`;
    }
    if (node.tagName === 'pre') node.properties['tabIndex'] = 0;

    const { href } = node.properties;
    if (typeof href !== 'string' || /^https?:/.test(href)) return;
    if (href.startsWith('#')) {
      node.properties['href'] = `#${prefix}-${href.slice(1)}`;
      return;
    }
    const base = new URL(path, REPO_BLOB);
    const target = new URL(href, base).href;
    if (!target.startsWith(REPO_BLOB)) throw new Error(`${path}: ${href} points outside the repository`);
    node.properties['href'] = target;
  });

  return unified().use(rehypeStringify).stringify(hast);
}

/**
 * @param {string} html
 * @param {(path: string) => Promise<string>} read
 * @returns {Promise<string>}
 */
export async function fillDocs (html, read) {
  const found = [...html.matchAll(PLACEHOLDER)];
  if (found.length === 0) throw new Error('found nowhere to put the docs');

  let output = html;
  for (const [whole, path = '', prefix = '', section] of found) {
    const body = renderDoc(await read(path), { path, prefix, section });
    output = output.replace(whole, () => `<div class="doc">\n${body}\n</div>`);
  }
  if (output.includes('data-doc=')) throw new Error('a place for docs was not understood');
  return output;
}

// Run only when executed directly, not when a test imports it.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all(MARKDOWN_PAGES.map(async name => {
    const target = new URL(`brand-dist/${name}`, ROOT);
    const html = await fillDocs(await readFile(target, 'utf8'), path => readFile(new URL(path, ROOT), 'utf8'));
    await writeFile(target, html);
    console.log(`rendered docs into ${fileURLToPath(target)}`);
  }));
}
