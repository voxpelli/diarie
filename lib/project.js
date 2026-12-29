import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { projectSnapshots } from './extensions-projection.js';
import { NoStoreError } from './extensions/diarium/store/errors.js';
import { assertNotPluginsOwnStore } from './extensions/diarium/store/root.js';
import { InputError } from './utils/errors.js';
import {
  contribute, detectSource, isNamedSource, readSource, sourceKey, sourceRootHints,
} from './extensions.js';

/** @import { ContributorPlugin, Coverage, Fact, LintResult, Snapshot, SourcePlugin } from './extensions-contract-types.d.ts' */
/** @import { ChecklistItem, Contribution, Task } from './extensions.js' */

/**
 * @typedef ProjectData
 * @property {ChecklistItem[]} items
 * @property {Task[]} tasks
 * @property {Array<'graph'|'checklist'>} sourceKinds
 * @property {Snapshot[]} snapshots
 * @property {Fact[]} facts
 * @property {Coverage[]} coverage
 */

/** @typedef {{root:string,sources:string[]} & ProjectData & {warnings:string[],validation:LintResult,contributions:Contribution[]}} Project */

const roadmap = 'ROADMAP.md';

/**
 * @typedef ProjectOptions
 * @property {string|undefined} [root]
 * @property {Array<string|SourcePlugin>|undefined} [sources] Markdown paths, registered selectors, or trusted source objects.
 * @property {Array<string|ContributorPlugin>|undefined} [extensions]
 * @property {string|undefined} [version]
 * @property {number|undefined} [timeout] Milliseconds to wait for each extension call. 30 seconds by default.
 */

/**
 * Explicit files are relative to the selected root.
 *
 * Discovery walks upward and the nearest STORE wins, as it always has. A `ROADMAP.md` is an
 * ordinary file that packages inside a project also have, so one found on the way does not hide
 * the store above it. It does win at a repository boundary: a store outside this git repository
 * belongs to something else, and so does a roadmap out there. `passedOver` names a roadmap the
 * walk went past, for `how` to report.
 *
 * @param {ProjectOptions} options
 * @returns {Promise<{
 *   root:string,
 *   sources:Array<string|SourcePlugin>,
 *   passedOver?:string
 * }>}
 */
export async function resolveProject ({ root, sources, timeout }) {
  if (root === '') {
    throw new InputError('--root must name a non-empty project path', undefined, 'EUSAGE');
  }
  /** @type {string|undefined} */
  let hinted;
  if (root === undefined) {
    const hints = await sourceRootHints(sources, timeout);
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
      if (typeof source !== 'string') return sourceKey(source.name);
      return isNamedSource(source) ? sourceKey(source) : resolve(dir, source);
    }));
    if (keys.size !== sources.length) throw new InputError('Repeated source', undefined, 'EUSAGE');
    for (const source of sources) {
      if (typeof source !== 'string') {
        await detectSource({ root: dir, source: source.name, rootOrigin }, source, timeout);
      } else if (isNamedSource(source)) {
        await detectSource({ root: dir, source, rootOrigin });
      } else if (rootOrigin === 'discovered') {
        // As for `--source diarium`: naming the kind of source does not say whose project it is.
        assertNotPluginsOwnStore(dirname(resolve(dir, source)));
      }
    }
    return { root: dir, sources };
  }
  /** @type {string|undefined} */
  let roadmapDir;
  let leftRepository = false;
  const start = dir;
  for (;;) {
    const markdown = existsSync(join(dir, roadmap));
    if (await detectSource({ root: dir, source: 'diarium', rootOrigin })) {
      return {
        root: dir,
        sources: markdown ? ['diarium', roadmap] : ['diarium'],
        ...(roadmapDir !== undefined && { passedOver: join(roadmapDir, roadmap) }),
      };
    }
    if (markdown && !leftRepository) roadmapDir ??= dir;
    // A directory in a checkout, a FILE in a worktree or submodule. Both are a boundary.
    if (existsSync(join(dir, '.git'))) leftRepository = true;
    const last = explicit || dirname(dir) === dir;
    if (roadmapDir !== undefined && (last || leftRepository)) {
      if (rootOrigin === 'discovered') assertNotPluginsOwnStore(roadmapDir);
      return { root: roadmapDir, sources: [roadmap] };
    }
    // Names where the search STARTED. `dir` is `/` by now, and the remedy is `diarie init`.
    if (last) throw new NoStoreError(start, !explicit);
    dir = dirname(dir);
  }
}

/**
 * @param {string} root
 * @param {Array<string|SourcePlugin>} sources
 * @param {Pick<ProjectOptions, 'timeout'|'version'>} options
 * @returns {Promise<ProjectData & {
 *   warnings: string[],
 *   validation: LintResult
 * }>}
 */
async function readProjectSources (root, sources, { timeout, version }) {
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  /** @type {Snapshot[]} */
  const snapshots = [];
  for (const source of sources) {
    const name = typeof source === 'string' ? source : source.name;
    const next = await readSource({ root, source: name, version, visitedFiles }, typeof source === 'string' ? undefined : source, timeout);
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
  const data = await readProjectSources(root, sources, options);
  const sourceNames = sources.map(source => typeof source === 'string' ? source : source.name);
  const contributions = await contribute({
    root, facts: data.facts, items: data.items, sources: sourceNames, tasks: data.tasks, version: options.version,
  }, options.extensions, options.timeout);
  return { root, sources: sourceNames, ...data, contributions };
}
