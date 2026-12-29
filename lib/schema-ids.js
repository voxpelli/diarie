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
  // This is the sole GlobalId mint; the runtime check proves shape and the cast adds provenance.
  // ast-grep-ignore
  return /** @type {GlobalId} */ (value);
}
