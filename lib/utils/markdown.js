import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

/** @import { Root } from 'mdast' */

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter);

/**
 * Parse without rendering so callers can retain the original Markdown.
 *
 * @param {string} source
 * @returns {Root}
 */
export function parseMarkdown (source) {
  return parser.parse(source);
}
