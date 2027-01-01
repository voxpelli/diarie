import { realpath } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { projectSnapshots } from './extensions-projection.js';
import { describeExtension, readTasks } from './extensions.js';
import { problemFields } from './format.js';
import { resolveProject } from './project.js';
import { readProblems } from './source-diagnostics.js';

/** @import { Snapshot } from './extensions-contract-types.d.ts' */
/** @import { HowEntry } from './extensions.js' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions & {coverage?:boolean}} [options]
 * @returns {Promise<{root:string,extensions:HowEntry[],notRead?:string[]} & ReturnType<typeof problemFields>>}
 */
export async function howProject (options = {}) {
  const { passedOver, root, selected } = await resolveProject(options);
  /** @type {HowEntry[]} */
  const extensions = [];
  /** @type {Snapshot[]} */
  const snapshots = [];
  const reading = { root, version: options.version };
  for (const entry of selected) {
    const details = await describeExtension(entry, reading, options.timeout);
    if (options.coverage) {
      const snapshot = await readTasks(entry, reading, options.timeout);
      if (snapshot) {
        details.coverage = snapshot.coverage;
        snapshots.push(snapshot);
      }
    }
    extensions.push(details);
  }
  // Compose once, as in readProject. A dependency can be declared in a
  // different source, and complete coverage can still hide a dropped edge.
  const problems = snapshots.length ? problemFields(readProblems(projectSnapshots(snapshots))) : {};
  const result = { root, extensions, ...problems };
  if (passedOver === undefined) return result;
  // A roadmap below the store is normally linked from the root roadmap, and then it WAS read.
  const files = extensions.flatMap(({ guidance }) => guidance?.files ?? []);
  // An extension can name a file that is not there, and that one is not the roadmap either.
  const read = await Promise.all(files.map(file => realpath(resolve(root, file)).catch(() => {})));
  // A dangling link below the selected project is still worth reporting. Two
  // failed lookups do not establish that the files were the same.
  const nested = await realpath(passedOver).catch(() => {});
  if (nested && read.includes(nested)) return result;
  return { ...result, notRead: [relative(root, passedOver)] };
}
