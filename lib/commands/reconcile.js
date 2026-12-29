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

import { peowly } from 'peowly';

import { extensionFlags, selectExtensions } from '../flags/extensions.js';
import { outputFlags, projectFlags, requireRoot } from '../flags/index.js';
import { loadProject } from '../project.js';
import { reconcileProject } from '../reconcile.js';
import { ResultError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  jsonOut, problemLines, textOut, warn,
} from '../format.js';
import {
  evidenceLabel, incompleteLines, shortRevision, sourceLink,
} from '../source-links.js';

/** @import { SourcePlugin } from '../extensions-contract-types.d.ts' */
/** @import { Disagreement, Reconciliation } from '../reconcile.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...extensionFlags,
  all: {
    description: 'Also show claims that are answered, or not merged yet',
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
 * @typedef {Reconciliation & {messages:string[],unavailable:{name:string,error:string}[],errors:string[],warnings:string[]}} WorkResult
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
    messages: project.contributions.flatMap(({ messages = [] }) => messages),
    errors: project.validation.errors,
    warnings: project.warnings,
  };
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
  if ('url' in at) return [`    See ${plainText(at.url)}`];
  const place = `${sourceLink(root, at)}, ${plainText(id.slice(id.indexOf('/') + 1))}`;
  if (kind === 'closed-early') {
    const names = disagreement.waitsFor.map(other => plainText(other.id)).join(', ');
    const inside = disagreement.openChildren.map(other => plainText(other.id)).join(', ');
    return [
      `    If it is not done:        ${place}, status: pending`,
      ...(names ? [`    If it did not need them:  ${place}, deps: remove ${names}`] : []),
      ...(inside ? [`    If it is done without:    ${inside}, status: cancelled, or remove its parent`] : []),
    ];
  }
  const { evidence, unmatched = [] } = disagreement;
  const names = evidence.flatMap(({ at: said }) => {
    if ('revision' in said) return shortRevision(said.revision);
    return 'url' in said ? said.url : [];
  });
  const answers = names.map(name => `'${name.replaceAll("'", "''")} <what is left>'`);
  const [old, ...others] = unmatched;
  return [
    `    If it is done:    ${place}, status: completed`,
    ...(old !== undefined && !others.length && names.length === 1
      ? [plainText(`    If that answer still holds:  ${place}, answered: change ${old.split(/\s/)[0]} to ${names[0]}`)]
      : []),
    // A claim in a file has no name to answer it by. It can be corrected where it stands.
    ...(answers.length ? [plainText(`    If work is left:  ${place}, answered: [${answers.join(', ')}]`)] : []),
  ];
}

/**
 * @param {string} root
 * @param {Disagreement} disagreement
 * @returns {string[]}
 */
function disagreementLines (root, disagreement) {
  const heading = plainText(`  ${disagreement.id} is ${disagreement.status}`);
  if (disagreement.kind === 'closed-early') {
    return [
      heading,
      ...disagreement.waitsFor.map(({ id, status }) => plainText(`    but depends on ${id}, which is ${status}`)),
      ...disagreement.openChildren.map(({ id, status }) => plainText(`    but contains ${id}, which is ${status}`)),
      ...editLines(root, disagreement),
    ];
  }
  return [
    heading,
    ...disagreement.evidence.map(entry => `    but ${evidenceLabel(root, entry)}`),
    ...(disagreement.unmatched ?? []).map(answer =>
      plainText(`    It answers something that was not found. The commit may have been squashed, rebased or mistyped: ${answer}`)),
    ...editLines(root, disagreement),
  ];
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
    compared, coverage, disagreements, errors, messages, settled, unavailable, unmerged, warnings,
  } = workResult;
  for (const message of new Set([...warnings, ...errors])) warn(message);

  if (json) {
    jsonOut({
      disagreements,
      settled,
      unmerged,
      compared,
      ...(messages.length && { messages }),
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
    const hidden = [
      { doubts: settled, heading: 'Answered in the task', state: 'is still' },
      { doubts: unmerged, heading: 'Not merged yet', state: 'is' },
    ].filter(({ doubts }) => doubts.length);
    for (const { doubts, heading, state } of all ? hidden : []) {
      lines.push(`${heading} (${doubts.length})`);
      for (const { evidence, id, status } of doubts) {
        lines.push(plainText(`  ${id} ${state} ${status}`), ...evidence.map(entry => `    ${evidenceLabel(root, entry)}`));
      }
      lines.push('');
    }
    // Finding nothing is only good news when something was compared.
    if (compared.length) lines.push(`${disagreements.length ? 'Compared' : 'Nothing disagrees. Compared'} with: ${compared.map(name => plainText(name)).join(', ')}`);
    else lines.push('Compared with nothing: no selected extension brings evidence. Select one with --extension <name>.');
    if (hidden.length && !all) lines.push(`${hidden.map(({ doubts, heading }) => `${heading}: ${doubts.length}`).join('. ')}. Show with --all.`);
    lines.push(
      ...unavailable.map(({ error, name }) => plainText(`${name} unavailable — ${error}`)),
      ...messages.map(message => plainText(message)),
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
