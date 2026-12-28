import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { InputError } from './utils/errors.js';
import {
  contribute, detectSource, isNamedSource, readSource, sourceRootHints,
} from './extensions.js';

/**
 * @typedef {import('./extensions.js').SourceDiagnostics} SourceDiagnostics
 * @typedef ProjectData
 * @property {import('./extensions.js').ChecklistItem[]} items
 * @property {import('./extensions.js').Task[]} tasks
 * @property {import('./extensions.js').SourceKind[]} sourceKinds
 * @typedef {{root:string,sources:string[]} & ProjectData & SourceDiagnostics & {contributions:import('./extensions.js').Contribution[]}} Project
 */

const roadmap = 'ROADMAP.md';

/**
 * @typedef ProjectOptions
 * @property {string|undefined} [root]
 * @property {string[]|undefined} [sources] Markdown paths or registered selectors such as "liggare" and "diarium".
 * @property {Array<string|import('./extensions.js').Extension>|undefined} [extensions]
 * @property {string|undefined} [version]
 */

/**
 * Explicit files are relative to the selected root. Discovery stops at the
 * first project, even when it has ambiguous or malformed sources.
 *
 * @param {ProjectOptions} options
 * @returns {Promise<{root:string,sources:string[]}>}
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
    const keys = new Set(sources.map(source => isNamedSource(source) ? source : resolve(dir, source)));
    if (keys.size !== sources.length) throw new InputError('Repeated source', undefined, 'EUSAGE');
    for (const source of sources) {
      if (isNamedSource(source)) {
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
 * @param {string[]} sources
 * @param {string} [version]
 * @returns {Promise<ProjectData & SourceDiagnostics>}
 */
async function readProjectSources (root, sources, version) {
  /** @type {ProjectData & SourceDiagnostics} */
  const data = {
    items: [],
    tasks: [],
    sourceKinds: [],
    warnings: [],
    validation: { errors: [], warnings: [], notices: [], fileCount: 0 },
  };
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  for (const source of sources) {
    const next = await readSource({ root, source, version, visitedFiles });
    if (next.kind === 'graph' && data.sourceKinds.includes('graph')) {
      throw new InputError('Select one task graph source per project load', undefined, 'EUSAGE');
    }
    if (!data.sourceKinds.includes(next.kind)) data.sourceKinds.push(next.kind);
    if (next.kind === 'checklist') {
      for (const item of next.items) data.items.push(item);
    } else {
      for (const task of next.tasks) data.tasks.push(task);
    }
    data.warnings.push(...next.warnings);
    data.validation.errors.push(...next.validation.errors);
    data.validation.warnings.push(...next.validation.warnings);
    data.validation.notices.push(...next.validation.notices);
    data.validation.fileCount += next.validation.fileCount;
  }
  return data;
}

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<Project>}
 */
export async function loadProject (options = {}) {
  const { root, sources } = await resolveProject(options);
  const data = await readProjectSources(root, sources, options.version);
  const contributions = await contribute({ root, items: data.items, sources, tasks: data.tasks, version: options.version }, options.extensions);
  return { root, sources, ...data, contributions };
}
