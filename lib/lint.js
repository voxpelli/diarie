import { projectSnapshots } from './extensions-projection.js';
import { lintExtensions, lintSnapshot } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { LintResult, Snapshot } from './extensions-contract-types.d.ts' */
/** @import { ExtensionRead } from './extensions.js' */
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
  /** @type {ExtensionRead[]} */
  const readings = [];
  for (const entry of selected) {
    const answer = await lintSnapshot(entry, { root, version }, timeout);
    readings.push({ ...entry, snapshot: answer?.snapshot });
    if (!answer) continue;
    reports.push(answer.report);
    snapshots.push(answer.snapshot);
  }
  const { compositionErrors, facts, items, tasks, validation } = projectSnapshots(snapshots);
  reports.push(...await lintExtensions(readings, { root, version, facts, items, tasks }, timeout));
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
