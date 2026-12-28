import { lintContributors, lintSource } from './extensions.js';
import { resolveProject } from './project.js';

/**
 * @param {import('./project.js').ProjectOptions} [options]
 * @returns {Promise<import('./extensions.js').LintResult>}
 */
export async function lintProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  const reports = [];
  for (const source of sources) {
    reports.push(await lintSource({ root, source, visitedFiles, version: options.version }));
  }
  reports.push(...await lintContributors(root, sources, options.extensions));
  const incomplete = reports.flatMap(report => report.incomplete ?? []);
  return {
    errors: reports.flatMap(report => report.errors),
    warnings: reports.flatMap(report => report.warnings),
    notices: reports.flatMap(report => report.notices),
    fileCount: reports.reduce((count, report) => count + report.fileCount, 0),
    ...(incomplete.length && { incomplete }),
  };
}
