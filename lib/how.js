import { describeContributors, describeSource } from './extensions.js';
import { resolveProject } from './project.js';
import { TRACKER_DIR } from './schema.js';

/**
 * @param {import('./project.js').ProjectOptions} [options]
 * @returns {Promise<{root:string,sources:import('./extensions.js').HowEntry[],extensions:import('./extensions.js').HowEntry[]}>}
 */
export async function howProject (options = {}) {
  const { root, sources } = resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {import('./extensions.js').HowEntry[]} */
  const guidance = [];
  for (const source of sources) {
    if (source === 'yaml') {
      guidance.push({
        name: 'YAML',
        source,
        guidance: {
          covers: [
            `Reads the explicit task graph in ${TRACKER_DIR}/tasks/.`,
            'Uses task status, dependencies, and parent relationships to determine readiness.',
          ],
          limitations: [],
        },
      });
    } else {
      guidance.push(await describeSource({ root, source, visitedFiles }));
    }
  }
  return { root, sources: guidance, extensions: await describeContributors(root, sources, options.extensions) };
}
