import { factNamespace } from './extensions-contract.js';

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
 * An id for a key that nothing declares, when another key owns its display. It must match no task,
 * so that core withholds whatever waits for it. Quoted, it still says which key was meant.
 *
 * @param {FactKey} key
 * @param {{has:(display:string)=>boolean}} taken Every display that a declaration has.
 * @returns {GlobalId}
 */
export function unresolvedIdFromKey (key, taken) {
  const quoted = { namespace: factNamespace(JSON.stringify(key.namespace)), id: JSON.stringify(key.id) };
  const id = globalIdFromKey(quoted);
  return taken.has(id) ? unresolvedIdFromKey(quoted, taken) : id;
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
