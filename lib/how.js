import { describeContributors, describeSource } from './extensions.js';
import { resolveProject } from './project.js';

/**
 * @param {import('./project.js').ProjectOptions} [options]
 * @returns {Promise<{root:string,sources:import('./extensions.js').HowEntry[],extensions:import('./extensions.js').HowEntry[]}>}
 */
export async function howProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {import('./extensions.js').HowEntry[]} */
  const guidance = [];
  for (const source of sources) {
    guidance.push(await describeSource({ root, source, visitedFiles, version: options.version }));
  }
  return { root, sources: guidance, extensions: await describeContributors(root, sources, options.extensions) };
}
