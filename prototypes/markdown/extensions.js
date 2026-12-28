import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { InputError } from '../../lib/utils/errors.js';
import { readLiggare } from './liggare.js';

const builtins = new Map([
  ['liggare', {
    code: 'ELIGGARE',
    async read (root) {
      return { due: await readLiggare(root) };
    },
  }],
]);

async function configuredNames (root) {
  const path = resolve(root, 'diarie.config.json');
  let config;
  try {
    config = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw new InputError(`Cannot read ${path}: ${err.message}`, undefined, 'ECONFIG');
  }
  if (!Array.isArray(config?.extensions) || Object.keys(config).length !== 1 ||
      !config.extensions.every(name => typeof name === 'string')) {
    throw new InputError(`Expected only an extensions array of names in ${path}`, undefined, 'ECONFIG');
  }
  return config.extensions;
}

export async function selectExtensions (values) {
  const names = [...(values.extension ?? [])];
  if (values.liggare) names.push('liggare');
  if (values['no-extensions']) {
    if (names.length) throw new InputError('Conflicting extension flags', undefined, 'EUSAGE');
    return [];
  }
  const requested = names.length ? names : await configuredNames(values.root);
  for (const name of requested) {
    if (!builtins.has(name)) {
      throw new InputError(`Unknown extension "${name}"`, undefined, names.length ? 'EUSAGE' : 'ECONFIG');
    }
  }
  return [...new Set(requested)];
}

export async function readExtensions (names, root) {
  const results = {};
  for (const name of names) {
    const extension = builtins.get(name);
    try {
      results[name] = await extension.read(root);
    } catch (err) {
      results[name] = { code: extension.code, error: err.message };
    }
  }
  return results;
}
