import { stripVTControlCharacters } from 'node:util';
import { peowly } from 'peowly';

import { extensionFlags, selectExtensions } from '../flags/extensions.js';
import { outputFlags, projectFlags } from '../flags/index.js';
import { jsonOut, textOut } from '../format.js';
import { howProject } from '../how.js';

/** @import { CliCommand } from 'peowly-commands' */
/** @import { HowEntry } from '../extensions.js' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...extensionFlags,
});

/**
 * @param {HowEntry} entry
 * @returns {string[]}
 */
function explain ({ description, name, displayName = name, error, guidance, source, url }) {
  const selector = source ?? name;
  const title = `${source === undefined ? 'Extension' : 'Source'} ${selector}${displayName === selector ? '' : ` (${displayName})`}`;
  const heading = [title, ...[description, url].flatMap(text => text === undefined ? [] : [`  ${text}`])];
  if (error !== undefined) return [...heading, `  Guidance unavailable — ${error}`];
  if (!guidance) return [...heading, '  No guidance provided.'];
  const lines = [...heading, ...guidance.covers.map(message => `  ${message}`)];
  for (const file of guidance.files ?? []) lines.push(`  Reads ${file}`);
  for (const limitation of guidance.limitations) {
    const lead = limitation.locations?.length ? 'Read the source for' : 'Coverage limit —';
    lines.push(`  ${lead} ${limitation.description}`);
    for (const { file, line } of limitation.locations ?? []) lines.push(`    ${file}:${line}`);
    if (limitation.additionalLocations) lines.push(`    and ${limitation.additionalLocations} more`);
  }
  return lines;
}

/** @type {CliCommand} */
export const how = {
  description: 'Explain the selected sources, extensions and their coverage',

  async run (args, meta, { parentName }) {
    const { flags: opts } = peowly({
      ...meta,
      allowPositionals: false,
      args,
      name: `${parentName} how`,
      description: how.description,
      options: flags,
      usage: '[--root <dir>] [--source <source>] [--extension <name> | --no-extensions] [--json]',
    });
    const result = await howProject({ root: opts.root, sources: opts.source, extensions: selectExtensions(opts) });
    if (opts.json) {
      jsonOut(result);
      return;
    }
    const lines = [
      `Project ${result.root}`,
      ...(result.notRead ?? []).map(file => `Not read: ${file}. The task store above it selects the project; pass --root to read it instead.`),
      '',
      ...[...result.sources, ...result.extensions].flatMap(entry => [...explain(entry), '']),
      'Use ready for open candidates or ready graph tasks, stats for counts, and validate for source checks.',
      'Pass the same project and source options to those commands. Edit work in the original files.',
    ];
    textOut(stripVTControlCharacters(lines.join('\n')));
  },
};
