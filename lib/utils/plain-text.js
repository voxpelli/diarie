import { stripVTControlCharacters } from 'node:util';

/**
 * Text from a project or an extension, without anything that a terminal would act on.
 *
 * `stripVTControlCharacters()` is not enough by itself. It leaves a carriage return, which lets a
 * title overwrite the start of its own line, and an escape sequence with another one inside it comes
 * out as one that works. New lines and tabs stay.
 *
 * @param {string} text
 * @returns {string}
 */
export function plainText (text) {
  return stripVTControlCharacters(text).replaceAll(/(?![\n\t])\p{Cc}/gu, '');
}
