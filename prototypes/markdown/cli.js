#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { readLiggare } from './liggare.js';
import { readRoadmap } from './roadmap.js';

const usage = `Usage: diarie list [file.md ...] [--root DIR] [--state open|checked|all] [--liggare] [--json]

Reads ROADMAP.md in the current directory by default. Relative paths resolve
against --root when supplied. State defaults to all. Open means unchecked.
--liggare adds due reminders from the existing project ledger via liggare-mcp.
`;

function sourceLink (root, source) {
  const path = resolve(root, source.file);
  const target = 'vscode://file' + pathToFileURL(path).pathname + ':' + source.line;
  const label = stripVTControlCharacters(source.file) + ':' + source.line;
  if (!process.stdout.isTTY) return label;
  return `\u001B]8;;${target}\u0007${label}\u001B]8;;\u0007`;
}

const args = process.argv.slice(2);
const wantsJson = args.slice(0, args.includes('--') ? args.indexOf('--') : args.length).includes('--json');
let code = 'EUSAGE';

try {
  const [command, ...options] = args;
  if (command === undefined || command === '--help') {
    process.stdout.write(usage);
  } else {
    if (command !== 'list') throw new Error('Expected the list command');
    const { positionals, values } = parseArgs({
      args: options,
      allowPositionals: true,
      options: {
        liggare: { type: 'boolean' },
        help: { type: 'boolean' },
        json: { type: 'boolean' },
        root: { type: 'string', 'default': process.cwd() },
        state: { type: 'string', 'default': 'all' },
      },
    });

    if (values.help) {
      process.stdout.write(usage);
    } else {
      const { state } = values;
      if (!['all', 'open', 'checked'].includes(state)) throw new Error('Expected --state open, checked, or all');
      const files = positionals.length ? positionals : ['ROADMAP.md'];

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

      const result = { sources: files, items: selected };
      if (values.liggare) {
        try {
          result.liggare = { due: await readLiggare(values.root) };
        } catch (err) {
          result.liggare = { code: 'ELIGGARE', error: err.message };
          process.exitCode = 1;
        }
      }

      if (values.json) {
        process.stdout.write(JSON.stringify(result, undefined, 2) + '\n');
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
    code: code === 'EREAD' ? err.code ?? code : code,
    error: err.message,
  };
  if (wantsJson) process.stdout.write(JSON.stringify(result) + '\n');
  else process.stderr.write(`diarie: ${result.error}\n`);
  process.exitCode = 1;
}
