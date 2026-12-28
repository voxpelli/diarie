#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { jsonOut, textOut, warn } from '../../lib/format.js';
import { InputError } from '../../lib/utils/errors.js';
import { readExtensions, selectExtensions } from './extensions.js';
import { readRoadmap } from './roadmap.js';

const usage = `Usage: diarie list [file.md ...] [--root DIR] [--state open|checked|all] [--extension NAME ... | --no-extensions] [-j | --json]

Reads ROADMAP.md in the current directory by default. Relative paths resolve
against --root when supplied. State defaults to all. Open means unchecked.
Read extensions from diarie.config.json in the selected root.
Repeat --extension to override the list or use --no-extensions to skip it.
Available: liggare (due reminders from an existing ledger).
`;

function sourceLink (root, source) {
  const path = resolve(root, source.file);
  const target = 'vscode://file' + pathToFileURL(path).pathname + ':' + source.line;
  const label = stripVTControlCharacters(source.file) + ':' + source.line;
  if (!process.stdout.isTTY) return label;
  return `\u001B]8;;${target}\u0007${label}\u001B]8;;\u0007`;
}

const args = process.argv.slice(2);
const wantsJson = args.slice(0, args.includes('--') ? args.indexOf('--') : args.length).some(arg => arg === '--json' || arg === '-j');
let code = 'EUSAGE';

try {
  const [command, ...options] = args;
  if (command === undefined || command === '--help') {
    textOut(usage);
  } else {
    if (command !== 'list') throw new Error('Expected the list command');
    const { positionals, values } = parseArgs({
      args: options,
      allowPositionals: true,
      options: {
        extension: { type: 'string', multiple: true },
        'no-extensions': { type: 'boolean' },
        liggare: { type: 'boolean' },
        help: { type: 'boolean' },
        json: { type: 'boolean', 'short': 'j' },
        root: { type: 'string', 'default': process.cwd() },
        state: { type: 'string', 'default': 'all' },
      },
    });

    if (values.help) {
      textOut(usage);
    } else {
      const { state } = values;
      if (!['all', 'open', 'checked'].includes(state)) throw new Error('Expected --state open, checked, or all');
      const files = positionals.length ? positionals : ['ROADMAP.md'];

      const names = await selectExtensions(values);
      code = 'EREAD';
      const documents = await Promise.all(files.map(async file => {
        const path = resolve(values.root, file);
        try {
          return await readFile(path, 'utf8');
        } catch (err) {
          throw Object.assign(new Error(`Cannot read ${file}: ${err.code ?? err.message}`), {
            code: err.code === 'ENOENT' ? 'ENOSOURCE' : 'EREAD',
          });
        }
      }));

      code = 'EPARSE';
      const items = documents.flatMap((markdown, index) => readRoadmap(files[index], markdown));
      const selected = items.filter(item => state === 'all' || item.checked === (state === 'checked'));

      const extensions = await readExtensions(names, values.root);
      const result = { sources: files, items: selected, ...extensions };
      if (Object.values(extensions).some(output => output.code)) process.exitCode = 1;

      if (values.json) {
        jsonOut(result);
      } else {
        for (const { checked, headings, source, title } of selected) {
          const section = headings.length ? ` (${headings.join(' / ')})` : '';
          process.stdout.write(`[${checked ? 'x' : ' '}] ${title} — ${sourceLink(values.root, source)}${section}\n`);
        }
        process.stdout.write(`${selected.length} of ${items.length} checkboxes across ${files.length} source file(s).\n`);
        if (result.liggare?.due) {
          process.stdout.write(`\nDue in Liggare (${result.liggare.due.length})\n`);
          for (const item of result.liggare.due) {
            const condition = item.condition ? ` [${item.condition}]` : '';
            const text = stripVTControlCharacters(`${item.term}${condition} ${item.title}`);
            process.stdout.write(`${text} — ${sourceLink(values.root, item.source)}\n`);
          }
        } else if (result.liggare) {
          process.stdout.write(`Liggare unavailable — ${stripVTControlCharacters(result.liggare.error)}\n`);
        }
      }
    }
  }
} catch (err) {
  const result = {
    code: err instanceof InputError || code === 'EREAD' ? err.code ?? code : code,
    error: err.message,
  };
  if (wantsJson) jsonOut(result);
  else warn(result.error);
  process.exitCode = 1;
}
