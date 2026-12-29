import { projectSnapshots } from './extensions-projection.js';
import { lintContributors, lintSource } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { LintResult, Snapshot } from './extensions-contract-types.d.ts' */
/** @import { ProjectOptions } from './project.js' */

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<LintResult>}
 */
export async function lintProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {LintResult[]} */
  const reports = [];
  /** @type {Snapshot[]} */
  const snapshots = [];
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    const { report, snapshot } = await lintSource(
      { root, source: name, visitedFiles, version: options.version },
      typeof source === 'string' ? undefined : source,
      options.timeout
    );
    reports.push(report);
    snapshots.push(snapshot);
  }
  reports.push(...await lintContributors(
    root,
    sources.map(source => typeof source === 'string' ? source : source.name),
    options.extensions,
    options.timeout
  ));
  // What only shows once the sources are combined. `ready` computes over the same projection.
  const { compositionErrors } = projectSnapshots(snapshots);
  const incomplete = reports.flatMap(report => report.incomplete ?? []);
  return {
    errors: [...reports.flatMap(report => report.errors), ...compositionErrors],
    warnings: reports.flatMap(report => report.warnings),
    notices: reports.flatMap(report => report.notices),
    fileCount: reports.reduce((count, report) => count + report.fileCount, 0),
    ...(incomplete.length && { incomplete }),
  };
}
