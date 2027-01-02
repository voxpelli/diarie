import { REQUIRED_FIELDS } from './schema.js';

/** @import { TaskRow } from './schema.js' */

// Adding a TaskRow key must also classify it as required or optional.
// Keep the lookup private so callers cannot change what validation accepts.
const optional = /** @satisfies {Record<Exclude<keyof TaskRow, typeof REQUIRED_FIELDS[number]>, true>} */ ({
  acceptance_criteria: true,
  agent: true,
  answered: true,
  deps: true,
  description: true,
  labels: true,
  parent: true,
  priority: true,
  updated: true,
});
const known = new Set([...REQUIRED_FIELDS, ...Object.keys(optional)]);

/**
 * Only task rows have this closed vocabulary. Record frontmatter is separate.
 *
 * @param {Record<string, unknown>} row
 * @returns {string[]}
 */
export function unknownTaskFields (row) {
  return Object.keys(row).filter(key => !known.has(key)).map(key => `unknown field ${JSON.stringify(key)} is ignored`);
}
