/**
 * `diarie reconcile` — where the tasks disagree with what else is known about them.
 *
 * READ-ONLY, and the name needs that said: in other tools "reconcile" means "make it so". This
 * prints the edit and never makes it. There is no `--fix`, since that would be the write layer that
 * VISION.md refuses.
 *
 * A disagreement is not an error. A commit message is a claim, so the exit code is 0 unless
 * `--strict` asks for more. Then partial or missing evidence counts too, unlike in `ready`: there it
 * is a hint beside the answer, and here it IS the answer.
 *
 * Four parts — see `commands/ready.js` for the shape.
 */

import { stripVTControlCharacters } from 'node:util';

import { peowly } from 'peowly';

import { extensionFlags, selectExtensions } from '../flags/extensions.js';
import { outputFlags, projectFlags, requireRoot } from '../flags/index.js';
import { loadProject } from '../project.js';
import { reconcileProject } from '../reconcile.js';
import { evidenceLabel, incompleteLines, sourceLink } from '../source-links.js';
import { ResultError } from '../utils/errors.js';
import {
  jsonOut, problemLines, textOut, warn,
} from '../format.js';

/** @import { SourcePlugin } from '../extensions-contract-types.d.ts' */
/** @import { Disagreement, Reconciliation } from '../reconcile.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...extensionFlags,
  all: {
    description: 'Also show what a later update to the task has settled',
    type: 'boolean',
    'default': false,
  },
  strict: {
    description: 'Exit non-zero on a disagreement, or if the evidence is partial or missing',
    type: 'boolean',
    'default': false,
  },
});

/** @type {CliCommand} */
export const reconcile = {
  description: 'Show where tasks disagree with other evidence, and what to edit. Changes nothing',

  async run (argv, meta, { parentName }) {
    const input = await setupCommand(`${parentName} reconcile`, reconcile.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {boolean} all
 * @property {string[]|undefined} [extensions]
 * @property {boolean} json
 * @property {Array<string|SourcePlugin>} [sources]
 * @property {string} root
 * @property {boolean} strict
 * @property {string} [version]
 */

/**
 * @param {string} name
 * @param {string} description
 * @param {string[]} args
 * @param {CliMeta} meta
 * @returns {Promise<CommandContext>}
 */
async function setupCommand (name, description, args, meta) {
  const { flags: opts } = peowly({
    ...meta,
    allowPositionals: false,
    args,
    description,
    name,
    options: flags,
    usage: '[--extension <name>] [--all] [--strict] [--json]',
  });
  const { all, json, strict } = opts;
  return {
    all, json, strict, ...await requireRoot(opts), extensions: selectExtensions(opts), version: meta.pkg?.version ?? 'unknown',
  };
}

/**
 * @typedef {Reconciliation & {unavailable:{name:string,error:string}[],errors:string[],warnings:string[]}} WorkResult
 */

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'extensions'|'root'|'sources'|'version'>} options
 * @returns {Promise<WorkResult>}
 */
async function doTheWork (options) {
  const project = await loadProject(options);
  const { coverage, ...rest } = reconcileProject(project);
  return {
    ...rest,
    // A task that was not read cannot disagree, so what the sources missed counts too.
    coverage: [...project.coverage, ...coverage],
    unavailable: project.contributions.flatMap(({ error, name }) => error === undefined ? [] : [{ name, error }]),
    errors: project.validation.errors,
    warnings: project.warnings,
  };
}

/**
 * Today where the user is, since `updated` is written by hand.
 *
 * @returns {string}
 */
function today () {
  const now = new Date();
  // The UTC day of a time shifted by the local offset is the local day.
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * The edits that would settle it, one for each way it can be.
 *
 * @param {string} root
 * @param {Disagreement} disagreement
 * @returns {string[]}
 */
function editLines (root, disagreement) {
  const { at, id, kind } = disagreement;
  if (!at) return [];
  if ('url' in at) return [`    See ${stripVTControlCharacters(at.url)}`];
  const place = `${sourceLink(root, at)}, ${stripVTControlCharacters(id.slice(id.indexOf('/') + 1))}`;
  if (kind === 'closed-early') {
    const names = disagreement.waitsFor.map(other => stripVTControlCharacters(other.id)).join(', ');
    return [
      `    If it is not done:        ${place}, status: pending`,
      ...(names ? [`    If it did not need them:  ${place}, deps: remove ${names}`] : []),
    ];
  }
  const done = `    If it is done:    ${place}, status: completed`;
  const dates = disagreement.evidence.map(({ date }) => date);
  const last = dates.includes(undefined) ? undefined : dates.toSorted().at(-1);
  // No date to be later than, so only the evidence itself can be corrected.
  if (last === undefined) return [done];
  return [done, `    If work is left:  ${place}, updated: ${last < today() ? today() : `a day after ${last}`}`];
}

/**
 * @param {string} root
 * @param {Disagreement} disagreement
 * @returns {string[]}
 */
function disagreementLines (root, disagreement) {
  const heading = stripVTControlCharacters(`  ${disagreement.id} is ${disagreement.status}`);
  if (disagreement.kind === 'closed-early') {
    return [
      heading,
      ...disagreement.waitsFor.map(({ id, status }) => stripVTControlCharacters(`    but depends on ${id}, which is ${status}`)),
      ...disagreement.openChildren.map(({ id, status }) => stripVTControlCharacters(`    but contains ${id}, which is ${status}`)),
      ...editLines(root, disagreement),
    ];
  }
  return [heading, ...disagreement.evidence.map(entry => `    but ${evidenceLabel(root, entry)}`), ...editLines(root, disagreement)];
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} workResult
 * @param {Pick<CommandContext, 'all'|'json'|'root'|'strict'>} context
 * @returns {void}
 * @throws {ResultError} under `--strict`, when something disagrees or was not looked at
 */
function formatWorkResult (workResult, { all, json, root, strict }) {
  const {
    compared, coverage, disagreements, errors, settled, unavailable, warnings,
  } = workResult;
  for (const message of new Set([...warnings, ...errors])) warn(message);

  if (json) {
    jsonOut({
      disagreements,
      settled,
      compared,
      ...(coverage.length && { coverage }),
      ...(unavailable.length && { unavailable }),
      ...(warnings.length && { warnings }),
      ...(errors.length && { errors }),
    });
  } else {
    /** @type {string[]} */
    const lines = [];
    if (disagreements.length) {
      lines.push(`Disagrees (${disagreements.length})`, ...disagreements.flatMap(entry => disagreementLines(root, entry)), '');
    }
    if (settled.length && all) {
      lines.push(`Settled by a later update (${settled.length})`);
      for (const { evidence, id, status } of settled) {
        lines.push(
          stripVTControlCharacters(`  ${id} is ${status}, and was updated after`),
          ...evidence.map(entry => `    ${evidenceLabel(root, entry, 'said')}`)
        );
      }
      lines.push('');
    }
    // Finding nothing is only good news when something was compared.
    if (compared.length) lines.push(`${disagreements.length ? 'Compared' : 'Nothing disagrees. Compared'} with: ${compared.map(name => stripVTControlCharacters(name)).join(', ')}`);
    else lines.push('Compared with nothing: no selected extension brings evidence. Select one with --extension <name>.');
    if (settled.length && !all) lines.push(`${settled.length} settled by a later update. Show with --all.`);
    lines.push(
      ...unavailable.map(({ error, name }) => stripVTControlCharacters(`${name} unavailable — ${error}`)),
      ...incompleteLines(coverage),
      ...problemLines({ errors, warnings })
    );
    textOut(lines.join('\n'));
  }

  if (unavailable.length) process.exitCode = 1;
  const isUnsure = !compared.length || unavailable.length > 0 || errors.length > 0 || warnings.length > 0 ||
    coverage.some(({ state }) => state !== 'complete');
  if (strict && (disagreements.length || isUnsure)) throw new ResultError('something disagrees, or was not looked at');
}
