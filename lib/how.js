import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { describeExtension, readTasks } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { HowEntry } from './extensions.js' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions & {coverage?:boolean}} [options]
 * @returns {Promise<{root:string,extensions:HowEntry[],notRead?:string[]}>}
 */
export async function howProject (options = {}) {
  const { passedOver, root, selected } = await resolveProject(options);
  /** @type {HowEntry[]} */
  const extensions = [];
  const reading = { root, version: options.version };
  for (const entry of selected) {
    const details = await describeExtension(entry, reading, options.timeout);
    if (options.coverage) {
      const snapshot = await readTasks(entry, reading, options.timeout);
      if (snapshot) details.coverage = snapshot.coverage;
    }
    extensions.push(details);
  }
  if (passedOver === undefined) return { root, extensions };
  // A roadmap below the store is normally linked from the root roadmap, and then it WAS read.
  const files = extensions.flatMap(({ guidance }) => guidance?.files ?? []);
  // An extension can name a file that is not there, and that one is not the roadmap either.
  const read = await Promise.all(files.map(file => realpath(resolve(root, file)).catch(() => {})));
  // A dangling link below the selected project is still worth reporting. Two
  // failed lookups do not establish that the files were the same.
  const nested = await realpath(passedOver).catch(() => {});
  if (nested && read.includes(nested)) return { root, extensions };
  return { root, notRead: [relative(root, passedOver)], extensions };
}
