/** @import { GlobalId } from './schema.js' */

/**
 * @param {string} value
 * @returns {GlobalId}
 */
export function globalId (value) {
  const slash = value.indexOf('/');
  if (slash <= 0 || slash === value.length - 1) {
    throw new TypeError('Global identifiers must use namespace/id form');
  }
  // Only the Diarium form has this syntax. Protocol keys keep their structured components.
  // ast-grep-ignore
  return /** @type {GlobalId} */ (value);
}
