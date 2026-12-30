import { projectSnapshots } from './extensions-projection.js';
import { lintExtension, lintSnapshot } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { LintResult, Snapshot } from './extensions-contract-types.d.ts' */
/** @import { ProjectOptions, ReadOptions, ResolvedProject } from './project.js' */

/**
 * @param {ResolvedProject} project
 * @param {ReadOptions} [options]
 * @returns {Promise<LintResult>}
 */
export async function lintResolved ({ root, selected }, { timeout, version } = {}) {
  /** @type {LintResult[]} */
  const reports = [];
  /** @type {Snapshot[]} */
  const snapshots = [];
  for (const entry of selected) {
    const answer = await lintSnapshot(entry, { root, version }, timeout);
    if (!answer) continue;
    reports.push(answer.report);
    snapshots.push(answer.snapshot);
  }
  for (const entry of selected) {
    const report = await lintExtension(entry, { root, version }, timeout);
    if (report) reports.push(report);
  }
  // What only shows once everything is combined. `ready` computes over the same projection.
  const { compositionErrors, validation } = projectSnapshots(snapshots);
  const excerpts = [...validation.excerpts ?? [], ...reports.flatMap(report => report.excerpts ?? [])];
  const incomplete = reports.flatMap(report => report.incomplete ?? []);
  return {
    errors: [...reports.flatMap(report => report.errors), ...compositionErrors],
    warnings: reports.flatMap(report => report.warnings),
    notices: reports.flatMap(report => report.notices),
    fileCount: reports.reduce((count, report) => count + report.fileCount, 0),
    ...(incomplete.length && { incomplete }),
    ...(excerpts.length && { excerpts }),
  };
}

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<LintResult>}
 */
export async function lintProject (options = {}) {
  return lintResolved(await resolveProject(options), options);
}
