import { stripVTControlCharacters } from 'node:util';

/**
 * One line of text from a project, an extension or an error, without anything that a terminal would
 * act on. A line break becomes a space, since a title with one could otherwise add a task.
 *
 * @param {string} text
 * @returns {string}
 */
export function plainText (text) {
  return stripVTControlCharacters(text)
    .replaceAll(/[\n\v\f\r\u0085\u2028\u2029]\s*/g, ' ')
    .replaceAll(/(?!\t)\p{Cc}|[\u202A-\u202E\u2066-\u2069]/gu, '');
}

/**
 * Text that is meant to have several lines: an error body or a stack. Anything in it that a project
 * wrote must have been through `plainText()` first.
 *
 * @param {string} text
 * @returns {string}
 */
export function plainLines (text) {
  return text.split(/\r?\n/).map(line => plainText(line)).join('\n');
}
