import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isErrorWithCode, isObject, isStringArray } from '@voxpelli/typed-utils';
import { loadPlugins, resolvePluginsInOrder } from 'plugin-importer';

import { InputError } from './utils/errors.js';

const builtIns = new Map([
  ['hello-world', './extensions/hello-world/index.js'],
  ['liggare', './extensions/liggare/index.js'],
]);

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
 * @typedef ExtensionOutput
 * @property {Reminder[]} [due] Due reminders with source locations.
 * @property {string[]} [messages] Plain text to show alongside the readiness result.
 * @typedef Context
 * @property {string} root
 * @property {string|undefined} [version]
 * @property {readonly import('./roadmap.js').RoadmapItem[]} items
 * @property {readonly import('./store.js').Task[]} tasks
 * @typedef Extension
 * @property {string} name
 * @property {string[]} [dependencies]
 * @property {(context:Context) => Promise<ExtensionOutput>} contribute
 * @typedef {(ExtensionOutput & {name:string,error?:never}) | {name:string,code:string,error:string,due?:never,messages?:never}} Contribution
 */

const loadModule = loadPlugins(module => {
  const definition = isObject(module) ? module['default'] : undefined;
  if (!isObject(definition) || typeof definition['name'] !== 'string' ||
      typeof definition['contribute'] !== 'function') {
    throw new TypeError('Expected a default extension with a name and a contribute method');
  }
  return /** @type {Extension} */ (definition);
}, { meta: import.meta });

/**
 * Only trusted library callers supply implementations. Config can select
 * registered names, never module paths or executable commands.
 *
 * @param {Context} context
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<Contribution[]>}
 */
export async function contribute (context, requested) {
  const selected = requested ?? await configuredNames(context.root);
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

  const ordered = await resolvePluginsInOrder(names, name => {
    const extension = registry.get(name);
    if (extension) return extension;
    const modulePath = builtIns.get(name);
    if (!modulePath) throw new Error(`Missing dependency "${name}"`);
    return loadModule(modulePath);
  }).catch(cause => {
    throw new InputError(`Cannot load extensions: ${String(cause)}`, undefined, 'ECONFIG', { cause });
  });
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
