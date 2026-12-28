import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { contribute } from './extensions.js';
import { TRACKER_DIR } from './schema.js';
import { InputError } from './utils/errors.js';
import { lintTasks } from './validate.js';
import {
  assertNotPluginsOwnStore, hasStore, NoStoreError, readYaml,
} from './store.js';

/**
 * @typedef ProjectData
 * @property {import('./roadmap.js').RoadmapItem[]} items
 * @property {import('./store.js').LoadedTask[]} tasks
 * @property {string[]} warnings
 * @property {{errors:string[],warnings:string[],notices:string[],fileCount:number}} validation
 * @typedef {{root:string,sources:string[]} & ProjectData & {contributions:import('./extensions.js').Contribution[]}} Project
 */

const roadmap = 'ROADMAP.md';

/**
 * @typedef ProjectOptions
 * @property {string|undefined} [root]
 * @property {string[]|undefined} [sources] Markdown paths or the single selector "yaml".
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
      if (sources.length > 1) throw new InputError('Select YAML or Markdown files', undefined, 'EUSAGE');
      if (!hasStore(dir)) throw new NoStoreError(dir, false);
    } else if (new Set(sources.map(file => resolve(dir, file))).size !== sources.length) {
      throw new InputError('Repeated Markdown source', undefined, 'EUSAGE');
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
 * @returns {Promise<ProjectData>}
 */
async function readMarkdown (root, sources) {
  const { readRoadmap } = await import('./roadmap.js');
  const items = [];
  for (const file of sources) {
    let markdown;
    try {
      markdown = await readFile(resolve(root, file), 'utf8');
    } catch (err) {
      const code = isErrorWithCode(err) && err.code === 'ENOENT' ? 'ENOSOURCE' : 'EREAD';
      throw new InputError(`Cannot read ${file}: ${String(err)}`, undefined, code);
    }
    items.push(...readRoadmap(file, markdown));
  }
  const errors = items.filter(item => !item.title).map(({ source }) => `${source.file}:${source.line}: empty checkbox`);
  return {
    items,
    tasks: [],
    warnings: errors,
    validation: { errors, warnings: [], notices: [], fileCount: sources.length },
  };
}

/**
 * @param {string} root
 * @returns {Promise<ProjectData>}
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
  const data = sources[0] === 'yaml' ? await readGraph(root) : await readMarkdown(root, sources);
  const contributions = await contribute({ root, items: data.items, tasks: data.tasks, version: options.version }, options.extensions);
  return { root, sources, ...data, contributions };
}
