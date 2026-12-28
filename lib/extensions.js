import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isErrorWithCode, isObject, isStringArray } from '@voxpelli/typed-utils';
import { loadPlugins, resolvePluginsInOrder } from 'plugin-importer';

import { InputError } from './utils/errors.js';

const liggarePath = './extensions/liggare/index.js';

const builtIns = new Map([
  ['hello-world', './extensions/hello-world/index.js'],
  ['liggare', liggarePath],
]);

const checklistSources = new Map([['liggare', liggarePath]]);

/**
 * @param {string} root
 * @returns {Promise<string[]>}
 */
async function configuredNames (root) {
  const path = resolve(root, 'diarie.config.json');
  /** @type {unknown} */
  let config;
  try {
    config = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (isErrorWithCode(err) && err.code === 'ENOENT') return [];
    throw new InputError(`Cannot read ${path}: ${String(err)}`, undefined, 'ECONFIG');
  }
  if (!isObject(config) || !isStringArray(config['extensions']) || Object.keys(config).length !== 1) {
    throw new InputError(`Expected only an extensions array of names in ${path}`, undefined, 'ECONFIG');
  }
  return config['extensions'];
}

/**
 * @typedef Reminder
 * @property {number} id
 * @property {string} title
 * @property {string} term
 * @property {string|null} condition
 * @property {{file: string, line: number}} source
 * @typedef ChecklistItem
 * @property {string} title
 * @property {boolean} checked
 * @property {string[]} headings
 * @property {{file:string,line:number}} source
 * @property {string[]} links
 * @property {string[]} issueRefs
 * @property {Reminder} [reminder]
 * @typedef SourceContext
 * @property {string} root
 * @property {string} source
 * @property {Set<string>} [visitedFiles] Canonical paths already read in this project load.
 * @property {string|undefined} [version]
 * @typedef SourceData
 * @property {ChecklistItem[]} items
 * @property {import('./store.js').LoadedTask[]} tasks
 * @property {string[]} warnings
 * @property {{errors:string[],warnings:string[],notices:string[],fileCount:number}} validation
 * @typedef HowLimitation
 * @property {string} description
 * @property {Array<{file:string,line:number}>} [locations]
 * @property {number} [additionalLocations]
 * @typedef HowDescription
 * @property {string[]} covers
 * @property {HowLimitation[]} limitations
 * @property {string[]} [files]
 * @typedef HowEntry
 * @property {string} name
 * @property {string} [source]
 * @property {HowDescription|undefined} [guidance]
 * @typedef SourceExtension
 * @property {string} name
 * @property {(context:SourceContext) => Promise<SourceData>} readSource
 * @property {(context:SourceContext) => HowDescription|Promise<HowDescription>} [how]
 * @typedef ExtensionOutput
 * @property {Reminder[]} [due] Due reminders with source locations.
 * @property {string[]} [messages] Plain text to show alongside the readiness result.
 * @typedef Context
 * @property {string} root
 * @property {string|undefined} [version]
 * @property {readonly ChecklistItem[]} items
 * @property {readonly string[]} [sources]
 * @property {readonly import('./store.js').Task[]} tasks
 * @typedef Extension
 * @property {string} name
 * @property {string[]} [dependencies]
 * @property {(context:Context) => Promise<ExtensionOutput>} contribute
 * @property {(context:{root:string}) => HowDescription|Promise<HowDescription>} [how]
 * @typedef {(ExtensionOutput & {name:string,error?:never}) | {name:string,code:string,error:string,due?:never,messages?:never}} Contribution
 */

const loadModule = loadPlugins(module => {
  const definition = isObject(module) ? module['default'] : undefined;
  if (!isObject(definition) || typeof definition['name'] !== 'string' ||
      (typeof definition['contribute'] !== 'function' && typeof definition['readSource'] !== 'function')) {
    throw new TypeError('Expected a default extension with a name and a contribute or readSource method');
  }
  return /** @type {Extension|SourceExtension} */ (definition);
}, { meta: import.meta });

/**
 * @param {string} source
 * @returns {Promise<SourceExtension>}
 */
async function loadSource (source) {
  const path = checklistSources.get(source) ?? './extensions/roadmap/index.js';
  const extension = await loadModule(path).catch(cause => {
    throw new InputError(`Cannot load source extension for "${source}"`, undefined, 'ECONFIG', { cause });
  });
  if (!('readSource' in extension) || typeof extension.readSource !== 'function') {
    throw new InputError(`Missing source reader for "${source}"`, undefined, 'ECONFIG');
  }
  return extension;
}

/**
 * @param {SourceContext} context
 * @returns {Promise<SourceData>}
 */
export async function readChecklistSource (context) {
  const extension = await loadSource(context.source);
  return extension.readSource(context);
}

/**
 * @param {SourceContext} context
 * @returns {Promise<HowEntry>}
 */
export async function describeSource (context) {
  const extension = await loadSource(context.source);
  const guidance = extension.how ? await extension.how(context) : undefined;
  return { name: extension.name, source: context.source, guidance };
}

/**
 * Only trusted library callers supply implementations. Config can select
 * registered names, never module paths or executable commands.
 *
 * @param {string} root
 * @param {readonly string[]|undefined} sources
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<Extension[]>}
 */
async function resolveContributors (root, sources, requested) {
  const selected = requested ?? await configuredNames(root);
  if (!selected.length) return [];
  /** @type {Map<string, Extension>} */
  const registry = new Map();
  const names = selected.map(extension => {
    if (typeof extension === 'string') return extension;
    if (registry.has(extension.name)) {
      throw new InputError(`Duplicate extension "${extension.name}"`, undefined, 'ECONFIG');
    }
    registry.set(extension.name, extension);
    return extension.name;
  });
  const unknown = names.find(name => !registry.has(name) && !builtIns.has(name));
  if (unknown !== undefined) throw new InputError(`Unknown extension "${unknown}"`, undefined, requested ? 'EUSAGE' : 'ECONFIG');

  const primary = new Set(sources?.filter(source => checklistSources.has(source)));
  const ordered = await resolvePluginsInOrder(names, async name => {
    const extension = registry.get(name);
    if (extension) return extension;
    const modulePath = builtIns.get(name);
    if (!modulePath) throw new Error(`Missing dependency "${name}"`);
    const loaded = await loadModule(modulePath);
    if (!('contribute' in loaded) || typeof loaded.contribute !== 'function') throw new Error(`Missing contribution method for "${name}"`);
    return loaded;
  }).catch(cause => {
    throw new InputError(`Cannot load extensions: ${String(cause)}`, undefined, 'ECONFIG', { cause });
  });
  return ordered.filter(extension => !primary.has(extension.name));
}

/**
 * @param {string} root
 * @param {readonly string[]} sources
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<HowEntry[]>}
 */
export async function describeContributors (root, sources, requested) {
  const extensions = await resolveContributors(root, sources, requested);
  return Promise.all(extensions.map(async extension => ({
    name: extension.name,
    guidance: extension.how ? await extension.how({ root }) : undefined,
  })));
}

/**
 * @param {Context} context
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<Contribution[]>}
 */
export async function contribute (context, requested) {
  const ordered = await resolveContributors(context.root, context.sources, requested);
  /** @type {Contribution[]} */
  const results = [];
  for (const extension of ordered) {
    const { name } = extension;
    try {
      const output = await extension.contribute(context);
      results.push({ ...output, name });
    } catch (err) {
      results.push({ name, code: name === 'liggare' ? 'ELIGGARE' : 'EEXTENSION', error: String(err) });
    }
  }
  return results;
}
