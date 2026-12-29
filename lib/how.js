import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { describeExtension } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { HowEntry } from './extensions.js' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<{root:string,extensions:HowEntry[],notRead?:string[]}>}
 */
export async function howProject (options = {}) {
  const { passedOver, root, selected } = await resolveProject(options);
  /** @type {HowEntry[]} */
  const extensions = [];
  for (const entry of selected) {
    extensions.push(await describeExtension(entry, { root, version: options.version }, options.timeout));
  }
  if (passedOver === undefined) return { root, extensions };
  // A roadmap below the store is normally linked from the root roadmap, and then it WAS read.
  const files = extensions.flatMap(({ guidance }) => guidance?.files ?? []);
  // An extension can name a file that is not there, and that one is not the roadmap either.
  const read = await Promise.all(files.map(file => realpath(resolve(root, file)).catch(() => {})));
  return { root, ...(!read.includes(await realpath(passedOver)) && { notRead: [relative(root, passedOver)] }), extensions };
}
