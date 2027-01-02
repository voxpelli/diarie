import yaml from 'js-yaml';

/** @import { SourceExcerpt } from '../../../extensions-contract-types.d.ts' */
/** @typedef {Omit<SourceExcerpt,'file'>} YamlPoint */

/**
 * Keep the marked line, without the parser's surrounding context. The
 * opening delimiter is outside the YAML passed to the frontmatter parser.
 * Some errors (for example a second YAML document) have no mark.
 *
 * @param {unknown} cause
 * @param {number} [offset]
 * @returns {{reason:string,point?:YamlPoint}}
 */
export function yamlError (cause, offset = 0) {
  const message = cause instanceof Error ? cause.message : String(cause);
  const reason = ((cause instanceof yaml.YAMLException && cause.reason) || message).split(/\r?\n/, 1)[0] || 'YAML error';
  if (!(cause instanceof yaml.YAMLException) || !cause.mark) return { reason };
  const { buffer, column, line, position } = cause.mark;
  // A minified file can be one very long line. Keep the error column
  // absolute, even when only a window around that point is included.
  let start = Math.max(0, column - 48);
  const from = position - column + start;
  // Never send half a character at either edge of the window.
  let text = buffer.slice(from, position + 64).split(/[\r\n]/, 1)[0]?.replace(/\p{Surrogate}$/u, '') ?? '';
  if (/^\p{Surrogate}/u.test(text)) {
    text = text.slice(1);
    start++;
  }
  if (column - start > text.length) return { reason };
  return {
    reason,
    point: { line: line + 1 + offset, column: column + 1, text, ...(start && { startColumn: start + 1 }) },
  };
}
