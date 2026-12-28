import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { projectSnapshots } from './extensions-projection.js';
import { InputError } from './utils/errors.js';
import {
  contribute, detectSource, isNamedSource, readSource, sourceRootHints,
} from './extensions.js';

/**
 * @typedef ProjectData
 * @property {import('./extensions.js').ChecklistItem[]} items
 * @property {import('./extensions.js').Task[]} tasks
 * @property {Array<'graph'|'checklist'>} sourceKinds
 * @property {import('./extensions-contract-types.js').Snapshot[]} snapshots
 * @property {import('./extensions-contract-types.js').Fact[]} facts
 * @property {import('./extensions-contract-types.js').Coverage[]} coverage
 * @typedef {{root:string,sources:string[]} & ProjectData & {warnings:string[],validation:import('./extensions.js').LintResult,contributions:import('./extensions.js').Contribution[]}} Project
 */

const roadmap = 'ROADMAP.md';

/**
 * @typedef ProjectOptions
 * @property {string|undefined} [root]
 * @property {Array<string|import('./extensions.js').SourceExtension>|undefined} [sources] Markdown paths, registered selectors, or trusted source objects.
 * @property {Array<string|import('./extensions.js').Extension>|undefined} [extensions]
 * @property {string|undefined} [version]
 */

/**
 * Explicit files are relative to the selected root. Discovery stops at the
 * first project, even when it has ambiguous or malformed sources.
 *
 * @param {ProjectOptions} options
 * @returns {Promise<{
 *   root:string,
 *   sources:Array<string|import('./extensions.js').SourceExtension>
 * }>}
 */
export async function resolveProject ({ root, sources }) {
  if (root === '') {
    throw new InputError('--root must name a non-empty project path', undefined, 'EUSAGE');
  }
  let hinted;
  if (root === undefined) {
    const hints = await sourceRootHints(sources);
    const distinctHints = new Set(hints.filter(value => value !== undefined));
    if (distinctHints.size > 1) {
      throw new InputError('Source-specific root overrides disagree', undefined, 'ECONFIG');
    }
    hinted = distinctHints.values().next().value;
  }
  const explicit = root ?? (hinted || undefined);
  const rootOrigin = root !== undefined
    ? 'flag'
    : (hinted ? 'environment' : 'discovered');
  let dir = resolve(explicit || process.cwd());
  if (sources?.length) {
    const keys = new Set(sources.map(source => {
      if (typeof source !== 'string') return source.name;
      return isNamedSource(source) ? source : resolve(dir, source);
    }));
    if (keys.size !== sources.length) throw new InputError('Repeated source', undefined, 'EUSAGE');
    for (const source of sources) {
      if (typeof source !== 'string') {
        await detectSource({ root: dir, source: source.name, rootOrigin }, source);
      } else if (isNamedSource(source)) {
        await detectSource({ root: dir, source, rootOrigin });
      }
    }
    return { root: dir, sources };
  }
  for (;;) {
    const markdown = existsSync(join(dir, roadmap));
    const diarium = await detectSource({ root: dir, source: 'diarium', rootOrigin });
    if (markdown || diarium) {
      if (markdown && diarium) {
        throw new InputError('Both sources exist. Choose --source ROADMAP.md, --source diarium, or both', undefined, 'EUSAGE');
      }
      return { root: dir, sources: [markdown ? roadmap : 'diarium'] };
    }
    if (explicit || dirname(dir) === dir) {
      await readSource({ root: dir, source: 'diarium' });
      throw new InputError(`No project source found at ${dir}`, undefined, 'ENOSOURCE');
    }
    dir = dirname(dir);
  }
}

/**
 * @param {string} root
 * @param {Array<string|import('./extensions.js').SourceExtension>} sources
 * @param {string} [version]
 * @returns {Promise<ProjectData & {
 *   warnings:string[],
 *   validation:import('./extensions.js').LintResult
 * }>}
 */
async function readProjectSources (root, sources, version) {
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  const snapshots = [];
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    const next = await readSource({ root, source: name, version, visitedFiles }, typeof source === 'string' ? undefined : source);
    snapshots.push(next);
  }
  return { snapshots, ...projectSnapshots(snapshots) };
}

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<Project>}
 */
export async function loadProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  const data = await readProjectSources(root, sources, options.version);
  const sourceNames = sources.map(source => typeof source === 'string' ? source : source.name);
  const contributions = await contribute({ root, items: data.items, sources: sourceNames, tasks: data.tasks, version: options.version }, options.extensions);
  return { root, sources: sourceNames, ...data, contributions };
}
