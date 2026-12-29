/** @import { GlobalId } from './schema.js' */
/** @import { FactKey } from './extensions-contract-types.d.ts' */

/**
 * @param {FactKey} key
 * @returns {string}
 */
export function factKeyToken (key) {
  return JSON.stringify([String(key.namespace), key.id]);
}

/**
 * @param {FactKey} key
 * @returns {string}
 */
export function factKeyDisplay (key) {
  return `${key.namespace}/${key.id}`;
}

/**
 * @param {FactKey} key
 * @returns {GlobalId}
 */
export function globalIdFromKey (key) {
  if (key.namespace.length === 0 || key.id.length === 0) {
    throw new TypeError('Fact key components must not be empty');
  }
  // Structured protocol keys are the provenance for this mint; display syntax is preserved.
  // ast-grep-ignore
  return /** @type {GlobalId} */ (factKeyDisplay(key));
}
