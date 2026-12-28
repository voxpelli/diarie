import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

import { isErrorWithCode } from '@voxpelli/typed-utils';
import { peowly } from 'peowly';

import { readExtensions, selectExtensions } from '../extensions.js';
import { outputFlags } from '../flags/index.js';
import { jsonOut, textOut } from '../format.js';
import { InputError } from '../utils/errors.js';

const flags = /** @satisfies {import('peowly').AnyFlags} */ ({
  ...outputFlags,
  root: { type: 'string', description: 'Directory for roadmaps and diarie.config.json (default: cwd)' },
  state: { type: 'string', description: 'Checkbox state: all, open or checked', 'default': 'all' },
  extension: { type: 'string', multiple: true, description: 'Select a built-in extension (liggare), overriding config' },
  'no-extensions': { type: 'boolean', description: 'Skip configured extensions' },
});

/** @type {import('peowly-commands').CliCommand} */
export const list = {
  description: 'List Markdown checkboxes from ROADMAP.md or named files',
  async run (args, meta, { parentName }) {
    const { flags: opts, input } = peowly({
      ...meta,
      args,
      name: `${parentName} list`,
      description: list.description,
      usage: '[file.md ...] [--state open|checked|all] [--extension NAME | --no-extensions] [--json]',
      options: flags,
    });
    const root = resolve(opts.root ?? process.cwd());
    const result = await doTheWork({ ...opts, root, version: meta.pkg?.version ?? 'unknown', files: input.length ? input : ['ROADMAP.md'] });
    formatWorkResult(result, root, opts.json);
    if (result.extensions.liggare?.error) process.exitCode = 1;
  },
};

/**
 * @param {{ files: string[], version: string, state: string, root: string, extension?: string[] | undefined, 'no-extensions'?: boolean | undefined }} options
 * @returns {Promise<{sources:string[],items:import('../roadmap.js').RoadmapItem[],total:number,extensions:import('../extensions.js').ExtensionResults}>}
 */
export async function doTheWork (options) {
  const { files, root, state } = options;
  if (!['all', 'open', 'checked'].includes(state)) {
    throw new InputError('Expected --state open, checked, or all', undefined, 'EUSAGE');
  }
  const names = await selectExtensions(options);
  const { readRoadmap } = await import('../roadmap.js');
  const items = [];
  for (const file of files) {
    let markdown;
    try {
      markdown = await readFile(resolve(root, file), 'utf8');
    } catch (err) {
      const code = isErrorWithCode(err) && err.code === 'ENOENT' ? 'ENOSOURCE' : 'EREAD';
      throw new InputError(`Cannot read ${file}: ${String(err)}`, undefined, code);
    }
    items.push(...readRoadmap(file, markdown));
  }
  const selected = items.filter(item => state === 'all' || item.checked === (state === 'checked'));
  const extensions = await readExtensions(names, root, options.version);
  return { sources: files, items: selected, total: items.length, extensions };
}

/**
 * @param {string} root
 * @param {{ file: string, line: number }} source
 * @returns {string}
 */
function sourceLink (root, source) {
  const path = resolve(root, source.file);
  const target = 'vscode://file' + pathToFileURL(path).pathname + ':' + source.line;
  const label = stripVTControlCharacters(source.file) + ':' + source.line;
  if (!process.stdout.isTTY) return label;
  return `\u001B]8;;${target}\u0007${label}\u001B]8;;\u0007`;
}

/**
 * @param {Awaited<ReturnType<typeof doTheWork>>} result
 * @param {string} root
 * @param {boolean} json
 * @returns {void}
 */
function formatWorkResult ({ extensions, items, sources, total }, root, json) {
  if (json) return jsonOut({ sources, items, ...extensions });
  for (const { checked, headings, source, title } of items) {
    const section = headings.length ? ` (${headings.join(' / ')})` : '';
    textOut(`[${checked ? 'x' : ' '}] ${title} — ${sourceLink(root, source)}${section}`);
  }
  textOut(`${items.length} of ${total} checkboxes across ${sources.length} source file(s).`);
  const { liggare } = extensions;
  if (liggare?.due) {
    textOut(`\nDue in Liggare (${liggare.due.length})`);
    for (const item of liggare.due) {
      const condition = item.condition ? ` [${item.condition}]` : '';
      const text = stripVTControlCharacters(`${item.term}${condition} ${item.title}`);
      textOut(`${text} — ${sourceLink(root, item.source)}`);
    }
  } else if (liggare) {
    textOut(`Liggare unavailable — ${stripVTControlCharacters(liggare.error)}`);
  }
}
