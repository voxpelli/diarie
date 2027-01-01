import { peowly } from 'peowly';

import { jsonReport, problemLines, textOut } from '../format.js';
import { howProject } from '../how.js';
import { plainText } from '../utils/plain-text.js';
import {
  outputFlags, projectFlags, projectUsage, selectionFrom,
} from '../flags/index.js';

/** @import { CliCommand } from 'peowly-commands' */
/** @import { HowEntry } from '../extensions.js' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  coverage: {
    description: 'Read selected sources and show live coverage (may contact remote services)',
    type: 'boolean',
    'default': false,
  },
});

/**
 * @param {HowEntry} entry
 * @returns {string[]}
 */
function explain ({ coverage, description, name, displayName = name, error, guidance, provides, url }) {
  const title = `Extension ${name}${displayName === name ? '' : ` (${displayName})`}, for ${provides.join(' and ')}`;
  const heading = [title, ...[description, url].flatMap(text => text === undefined ? [] : [`  ${text}`])];
  for (const entry of coverage ?? []) {
    const reason = entry.state === 'complete' ? '' : ` — ${entry.reason}`;
    heading.push(`  Coverage (${entry.state}) — ${entry.scope}: ${entry.claim}${reason}`);
    if (entry.note) heading.push(`    ${entry.note}`);
  }
  if (error !== undefined) return [...heading, `  Guidance unavailable — ${error}`];
  if (!guidance) return [...heading, '  No guidance provided.'];
  const lines = [...heading, ...guidance.covers.map(message => `  ${message}`)];
  const details = (guidance.files ?? []).map(file => `  Reads ${file}`);
  const effects = { changed: 'Changed input —', omitted: 'Omitted input —' };
  for (const { additionalLocations, description, effect, locations } of guidance.limitations) {
    const target = effect ? lines : details;
    const lead = effect ? effects[effect] : (locations?.length ? 'Read the source for' : 'Coverage limit —');
    target.push(`  ${lead} ${description}`);
    for (const { file, line } of locations ?? []) target.push(`    ${file}:${line}`);
    if (additionalLocations) target.push(`    and ${additionalLocations} more`);
  }
  return [...lines, ...details];
}

/** @type {CliCommand} */
export const how = {
  description: 'Explain what is read, by which extensions, and what they cover',

  async run (args, meta, { parentName }) {
    const { flags: opts, input } = peowly({
      ...meta,
      args,
      name: `${parentName} how`,
      description: how.description,
      options: flags,
      usage: `${projectUsage} [--coverage] [--json]`,
    });
    const result = await howProject({ ...selectionFrom(opts, input), coverage: opts.coverage });
    // Guidance is optional, but a hook that failed to answer is an operational error.
    if (result.extensions.some(entry => entry.error !== undefined)) process.exitCode = 1;
    if (opts.json) {
      jsonReport(result);
      return;
    }
    const lines = [
      `Project ${result.root}`,
      ...problemLines(result),
      ...(result.notRead ?? []).map(file => `Not read: ${file}. Diarie selected the project above it. Pass --root to select its directory.`),
      '',
      ...result.extensions.flatMap(entry => [...explain(entry), '']),
      'Use ready for open candidates or ready graph tasks, stats for counts, and validate to check them.',
      'Pass the same files and options to those commands. Edit work in the original files.',
    ];
    textOut(...lines.map(line => plainText(line)));
  },
};
