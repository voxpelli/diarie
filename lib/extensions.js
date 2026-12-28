import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isErrorWithCode, isObject, isStringArray } from '@voxpelli/typed-utils';

import { InputError } from './utils/errors.js';

/**
 * @typedef ExtensionResults
 * @property {{due: import('./liggare.js').Reminder[], error?: never} | {code: string, error: string, due?: never}} [liggare]
 */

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
 * @param {{root:string, extension?:string[]|undefined, 'no-extensions'?:boolean|undefined}} options
 * @returns {Promise<string[]>}
 */
export async function selectExtensions (options) {
  if (options['no-extensions']) {
    if (options.extension?.length) throw new InputError('Conflicting extension flags', undefined, 'EUSAGE');
    return [];
  }
  const names = options.extension ?? await configuredNames(options.root);
  for (const name of names) {
    if (name !== 'liggare') {
      throw new InputError(`Unknown extension "${name}"`, undefined, options.extension ? 'EUSAGE' : 'ECONFIG');
    }
  }
  return names;
}

/**
 * @param {string[]} names
 * @param {string} root
 * @param {string} version
 * @returns {Promise<ExtensionResults>}
 */
export async function readExtensions (names, root, version) {
  if (!names.includes('liggare')) return {};
  try {
    const { readLiggare } = await import('./liggare.js');
    return { liggare: { due: await readLiggare(root, version) } };
  } catch (err) {
    return { liggare: { code: 'ELIGGARE', error: err instanceof Error ? err.message : String(err) } };
  }
}
