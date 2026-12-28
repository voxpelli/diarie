import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { contribute, readChecklistSource } from './extensions.js';
import { TRACKER_DIR } from './schema.js';
import { InputError } from './utils/errors.js';
import { lintTasks } from './validate.js';
import {
  assertNotPluginsOwnStore, hasStore, NoStoreError, readYaml,
} from './store.js';

/**
 * @typedef {import('./extensions.js').SourceData} SourceData
 * @typedef {{root:string,sources:string[]} & SourceData & {contributions:import('./extensions.js').Contribution[]}} Project
 */

const roadmap = 'ROADMAP.md';

/**
 * @typedef ProjectOptions
 * @property {string|undefined} [root]
 * @property {string[]|undefined} [sources] Markdown paths, the "liggare" provider, or "yaml" alone.
 * @property {Array<string|import('./extensions.js').Extension>|undefined} [extensions]
 * @property {string|undefined} [version]
 */

/**
 * Explicit files are relative to the selected root. Discovery stops at the
 * first project, even when it has ambiguous or malformed sources.
 *
 * @param {ProjectOptions} options
 * @returns {{root:string,sources:string[]}}
 */
export function resolveProject ({ root, sources }) {
  const explicit = root || process.env['TASKS_ROOT'];
  let dir = resolve(explicit || process.cwd());
  if (sources?.length) {
    if (sources.includes('yaml')) {
      if (sources.length > 1) throw new InputError('Select YAML alone or select checklist sources', undefined, 'EUSAGE');
      if (!hasStore(dir)) throw new NoStoreError(dir, false);
    } else if (new Set(sources.map(file => file === 'liggare' ? file : resolve(dir, file))).size !== sources.length) {
      throw new InputError('Repeated checklist source', undefined, 'EUSAGE');
    }
    return { root: dir, sources };
  }
  for (;;) {
    const markdown = existsSync(join(dir, roadmap));
    const yaml = hasStore(dir);
    if (markdown || yaml) {
      if (!explicit) assertNotPluginsOwnStore(dir);
      if (markdown && yaml) {
        throw new InputError('Both sources exist. Choose --source ROADMAP.md or --source yaml', undefined, 'EUSAGE');
      }
      return { root: dir, sources: [markdown ? roadmap : 'yaml'] };
    }
    if (explicit || dirname(dir) === dir) throw new NoStoreError(resolve(explicit || process.cwd()), !explicit, `ROADMAP.md or ${TRACKER_DIR}/`);
    dir = dirname(dir);
  }
}

/**
 * @param {string} root
 * @param {string[]} sources
 * @param {string} [version]
 * @returns {Promise<SourceData>}
 */
async function readChecklists (root, sources, version) {
  /** @type {SourceData} */
  const data = {
    items: [],
    tasks: [],
    warnings: [],
    validation: { errors: [], warnings: [], notices: [], fileCount: 0 },
  };
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  for (const source of sources) {
    const next = await readChecklistSource({ root, source, version, visitedFiles });
    for (const item of next.items) data.items.push(item);
    for (const task of next.tasks) data.tasks.push(task);
    data.warnings.push(...next.warnings);
    data.validation.errors.push(...next.validation.errors);
    data.validation.warnings.push(...next.validation.warnings);
    data.validation.notices.push(...next.validation.notices);
    data.validation.fileCount += next.validation.fileCount;
  }
  return data;
}

/**
 * @param {string} root
 * @returns {Promise<SourceData>}
 */
async function readGraph (root) {
  /** @type {string[]} */
  const warnings = [];
  const { files, notices, parseErrors, tasks } = await readYaml(root, message => warnings.push(message));
  const lint = lintTasks(files);
  const errors = [...parseErrors, ...lint.errors];
  return {
    tasks,
    items: [],
    warnings,
    validation: { errors, warnings: lint.warnings, notices, fileCount: files.length },
  };
}

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<Project>}
 */
export async function loadProject (options = {}) {
  const { root, sources } = resolveProject(options);
  const data = sources[0] === 'yaml' ? await readGraph(root) : await readChecklists(root, sources, options.version);
  const contributions = await contribute({ root, items: data.items, sources, tasks: data.tasks, version: options.version }, options.extensions);
  return { root, sources, ...data, contributions };
}
