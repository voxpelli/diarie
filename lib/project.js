import { existsSync } from 'node:fs';
import {
  dirname, join, relative, resolve,
} from 'node:path';

import { extensionKey, extensionPackage } from './extensions-packages.js';
import { projectSnapshots } from './extensions-projection.js';
import { TRACKER_LABEL } from './extensions/diarium/schema.js';
import { PluginStoreError } from './extensions/diarium/store/errors.js';
import { isDirectory } from './extensions/diarium/store/utils.js';
import { InputError } from './utils/errors.js';
import { gitBoundary, isPresent } from './utils/files.js';
import {
  chosen, CONFIG_FILE, configuredExtensions, contribute, loadExtensions, readTasks,
} from './extensions.js';
import {
  assertNotPluginsOwnStore, hasStore, resolveRoot, rootFromEnv,
} from './extensions/diarium/store/root.js';

/** @import { Coverage, Fact, LintResult, Snapshot, SnapshotDiagnostic } from './extensions-contract-types.d.ts' */
/** @import { ChecklistItem, Choice, Contribution, ExtensionEntry, ExtensionRead, Selected, Task } from './extensions.js' */

/**
 * @typedef ProjectData
 * @property {ChecklistItem[]} items
 * @property {Task[]} tasks
 * @property {Array<'graph'|'checklist'>} sourceKinds
 * @property {Snapshot[]} snapshots
 * @property {SnapshotDiagnostic[]} diagnostics
 * @property {Fact[]} facts
 * @property {Coverage[]} coverage
 */

/** @typedef {{root:string,extensions:string[]} & ProjectData & {warnings:string[],validation:LintResult,contributions:Contribution[]}} Project */

const ROADMAP = 'ROADMAP.md';

/**
 * A project without a default source can already have a plan. The
 * store reader has its own recovery advice for an explicit YAML read.
 *
 * @param {string} root
 * @param {boolean} searched
 * @returns {InputError}
 */
function noProjectSource (root, searched) {
  const where = searched ? `${root} or any parent within this project` : root;
  return new InputError(
    `no ${ROADMAP} or ${TRACKER_LABEL} in ${where} — name your Markdown file, e.g. \`diarie how TODO.md\`, or select another project with --root`,
    undefined,
    'ENOSTORE'
  );
}

/**
 * What to read. The YAML store and `ROADMAP.md` are read when they exist, with what the project's
 * config adds. `extensions` adds to that, `only` and `files` replace it.
 *
 * @typedef Selection
 * @property {string|undefined} [root]
 * @property {readonly ExtensionEntry[]|undefined} [extensions] Names, trusted objects, or either with settings.
 * @property {readonly ExtensionEntry[]|undefined} [only] Exactly these and nothing else.
 * @property {readonly string[]|undefined} [files] Exactly these Markdown files, relative to `root`, or else to the current directory.
 * @property {boolean|undefined} [config] False to leave out what the project's config adds.
 */

/**
 * @typedef ReadOptions
 * @property {string|undefined} [version]
 * @property {number|undefined} [timeout] Milliseconds to wait for each extension call. 30 seconds by default.
 */

/** @typedef {Selection & ReadOptions} ProjectOptions */

/**
 * @typedef ResolvedProject
 * @property {string} root
 * @property {Selected[]} selected
 * @property {string} [passedOver] A roadmap that the search went past, for `how` to report.
 */

/**
 * @typedef Place
 * @property {string} root
 * @property {string[]} found What it has that Diarie reads by itself.
 * @property {string} [passedOver]
 */

/**
 * A store or config marks a project. A package roadmap on the way up
 * does not hide either. Stop at this checkout even if there is nothing
 * to read here. An outer store could bring its own roadmap and config.
 *
 * @param {string|undefined} explicit
 * @param {{allowEmpty:boolean,usesStore:boolean}} options
 * @returns {Place}
 */
function findProject (explicit, { allowEmpty, usesStore }) {
  const start = resolve(explicit ?? process.cwd());
  /** @type {string|undefined} */
  let roadmapDir;
  /**
   * @param {string} root
   * @param {string[]} found
   * @returns {Place}
   */
  const discovered = (root, found) => {
    if (explicit === undefined) assertNotPluginsOwnStore(root);
    return { root, found };
  };
  for (let dir = start; ; dir = dirname(dir)) {
    const markdown = isPresent(join(dir, ROADMAP));
    const store = hasStore(dir, usesStore);
    if (store || isPresent(join(dir, CONFIG_FILE))) {
      return {
        ...discovered(dir, [...(store ? ['diarium'] : []), ...(markdown ? ['roadmap'] : [])]),
        ...(roadmapDir !== undefined && { passedOver: join(roadmapDir, ROADMAP) }),
      };
    }
    if (markdown) roadmapDir ??= dir;
    const boundary = gitBoundary(dir);
    if (!boundary && explicit === undefined && dirname(dir) !== dir) continue;
    if (roadmapDir !== undefined) return discovered(roadmapDir, ['roadmap']);
    if (allowEmpty && (explicit === undefined || isDirectory(start))) {
      return discovered(boundary === 'checkout' ? dir : start, []);
    }
    throw noProjectSource(start, explicit === undefined);
  }
}

/**
 * The project around the current directory, for what a named file links to and what other
 * extensions read. The file itself needs none, so what is wrong with a store there does not matter.
 *
 * @returns {string}
 */
function surroundingRoot () {
  try {
    return findProject(undefined, { allowEmpty: true, usesStore: false }).root;
  } catch (err) {
    if (err instanceof InputError && !(err instanceof PluginStoreError)) return process.cwd();
    throw err;
  }
}

/**
 * @param {readonly string[]} files
 * @param {string|undefined} explicit
 * @param {boolean} usesStore
 * @returns {{root:string,choice:Choice}}
 */
function chooseFiles (files, explicit, usesStore) {
  // A named file is relative to --root or cwd. DIARIUM_ROOT selects
  // the store alongside it, without redirecting that file.
  const selected = explicit ?? (usesStore ? rootFromEnv() : undefined);
  const root = selected ? resolve(selected) : surroundingRoot();
  if (selected && !isDirectory(root)) throw new InputError(`There is no directory ${root}`, undefined, 'ENOSOURCE');
  const paths = files.map(file => {
    const path = resolve(explicit ?? '', file);
    if (!file.includes('.') && extensionPackage(file) !== undefined && !existsSync(path)) {
      throw new InputError(`There is no file ${file}. To use the extension, write --extension ${file} or --only ${file}`, undefined, 'ENOSOURCE');
    }
    // The file's own name does not say whose project it is.
    if (explicit === undefined) assertNotPluginsOwnStore(dirname(path), selected);
    return relative(root, path);
  });
  if (new Set(paths).size !== paths.length) throw new InputError('Repeated file', undefined, 'EUSAGE');
  return { root, choice: { name: 'roadmap', checked: true, settings: { files: paths } } };
}

/**
 * @param {Map<string, Choice>} configured
 * @param {Map<string, Choice>} requested
 * @returns {Map<string, Choice>} All of both. The config has the settings, unless the caller gave some.
 */
function combine (configured, requested) {
  const all = new Map(configured);
  for (const [key, choice] of requested) all.set(key, { ...configured.get(key), ...choice });
  return all;
}

/**
 * Resolve a required built-in store during selection, before command-specific
 * validation. A caller-supplied extension with the same name owns its own inputs.
 *
 * @param {string} root
 * @param {Map<string, Choice>} choices
 */
function requireSelectedStore (root, choices) {
  const store = choices.get('diarium');
  if (store && !store.definition) resolveRoot({ root });
}

/**
 * @param {ProjectOptions} [selection]
 * @returns {Promise<ResolvedProject>}
 */
export async function resolveProject ({ config = true, extensions = [], files = [], only, root, timeout } = {}) {
  if (root === '') {
    throw new InputError('--root must name a non-empty project path', undefined, 'EUSAGE');
  }
  if (only && (extensions.length || files.length || !config)) {
    throw new InputError('--only says exactly what to use, so it cannot be combined with --extension, --no-extensions or a file', undefined, 'EUSAGE');
  }
  const requested = chosen(only ?? extensions, 'EUSAGE');
  if (files.length) {
    if (requested.has('roadmap')) throw new InputError('A file is read by the roadmap extension already', undefined, 'EUSAGE');
    const { choice, root: dir } = chooseFiles(files, root, requested.has('diarium'));
    requireSelectedStore(dir, requested);
    return { root: dir, selected: await loadExtensions(dir, new Map([['roadmap', choice], ...requested]), timeout) };
  }

  const usesStore = !only || requested.has('diarium');
  const explicit = root ?? (usesStore ? rootFromEnv() || undefined : undefined);
  const place = findProject(explicit, { allowEmpty: requested.size > 0, usesStore });
  /** @type {Map<string, Choice>} */
  const configured = config ? await configuredExtensions(place.root) : new Map();
  const byItself = new Map(place.found.map(name => [extensionKey(name), { name }]));
  const choices = only
    ? new Map([...combine(configured, requested)].filter(([key]) => requested.has(key)))
    : combine(combine(byItself, configured), requested);
  if (!place.found.includes('diarium')) requireSelectedStore(place.root, choices);
  const selected = await loadExtensions(place.root, choices, timeout);
  if (!selected.some(({ extension }) => extension.readSnapshot)) {
    if (only) throw new InputError(`Nothing in --only has tasks to read: ${only.length ? [...requested.values()].map(({ name }) => name).join(', ') : 'it is empty'}`, undefined, 'EUSAGE');
    throw noProjectSource(place.root, false);
  }
  return { ...(place.passedOver !== undefined && { passedOver: place.passedOver }), root: place.root, selected };
}

/**
 * @param {ResolvedProject} project
 * @param {ReadOptions & {contributions?:boolean}} [options] `contributions: false` when the answer has no place for them.
 * @returns {Promise<Project>}
 */
export async function readProject ({ root, selected }, { contributions = true, timeout, version } = {}) {
  /** @type {ExtensionRead[]} */
  const readings = [];
  for (const entry of selected) {
    const snapshot = await readTasks(entry, { root, version }, timeout);
    readings.push({ ...entry, snapshot });
  }
  const snapshots = readings.flatMap(({ snapshot }) => snapshot ?? []);
  const data = { snapshots, ...projectSnapshots(snapshots) };
  const { facts, items, tasks } = data;
  return {
    root,
    extensions: selected.map(({ extension }) => extension.name),
    ...data,
    contributions: contributions ? await contribute(readings, { root, version, facts, items, tasks }, timeout) : [],
  };
}

/**
 * @param {ProjectOptions} [options]
 * @returns {Promise<Project>}
 */
export async function loadProject (options = {}) {
  return readProject(await resolveProject(options), options);
}
