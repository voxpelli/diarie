import { lintContributors, lintSource } from './extensions.js';
import { resolveProject } from './project.js';

/** @import { LintResult } from './extensions.js' */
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
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    reports.push(await lintSource(
      { root, source: name, visitedFiles, version: options.version },
      typeof source === 'string' ? undefined : source
    ));
  }
  reports.push(...await lintContributors(
    root,
    sources.map(source => typeof source === 'string' ? source : source.name),
    options.extensions
  ));
  const incomplete = reports.flatMap(report => report.incomplete ?? []);
  return {
    errors: reports.flatMap(report => report.errors),
    warnings: reports.flatMap(report => report.warnings),
    notices: reports.flatMap(report => report.notices),
    fileCount: reports.reduce((count, report) => count + report.fileCount, 0),
    ...(incomplete.length && { incomplete }),
  };
}
