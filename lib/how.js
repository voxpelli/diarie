import { realpath } from 'node:fs/promises';
import { relative } from 'node:path';

import { describeContributors, describeSource } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { HowEntry } from './extensions.js' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<{root:string,sources:HowEntry[],extensions:HowEntry[],notRead?:string[]}>}
 */
export async function howProject (options = {}) {
  const { passedOver, root, sources } = await resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {HowEntry[]} */
  const guidance = [];
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    guidance.push(await describeSource(
      { root, source: name, visitedFiles, version: options.version },
      typeof source === 'string' ? undefined : source,
      options.timeout
    ));
  }
  // A roadmap below the store is normally linked from the root roadmap, and then it WAS read.
  const skipped = passedOver !== undefined && !visitedFiles.has(await realpath(passedOver));
  return {
    root,
    ...(skipped && { notRead: [relative(root, passedOver)] }),
    sources: guidance,
    extensions: await describeContributors(
      root,
      sources.map(source => typeof source === 'string' ? source : source.name),
      options.extensions,
      options.timeout
    ),
  };
}
