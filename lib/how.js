import { describeContributors, describeSource } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { HowEntry } from './extensions.js' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<{root:string,sources:HowEntry[],extensions:HowEntry[]}>}
 */
export async function howProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {HowEntry[]} */
  const guidance = [];
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    guidance.push(await describeSource(
      { root, source: name, visitedFiles, version: options.version },
      typeof source === 'string' ? undefined : source
    ));
  }
  return {
    root,
    sources: guidance,
    extensions: await describeContributors(
      root,
      sources.map(source => typeof source === 'string' ? source : source.name),
      options.extensions
    ),
  };
}
