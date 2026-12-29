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

import { readProject } from '../project.js';
import { reconcileProject } from '../reconcile.js';
import { ResultError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  outputFlags, projectFlags, projectUsage, requireProject,
} from '../flags/index.js';
import {
  jsonOut, problemLines, textOut, warn,
} from '../format.js';
import {
  evidenceLabel, incompleteLines, revisionNames, sourceLink,
} from '../source-links.js';

/** @import { Evidence } from '../evidence.js' */
/** @import { ResolvedProject } from '../project.js' */
/** @import { Disagreement, Reconciliation } from '../reconcile.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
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
 * @property {boolean} json
 * @property {ResolvedProject} project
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
  const { flags: opts, input } = peowly({
    ...meta,
    args,
    description,
    name,
    options: flags,
    usage: `${projectUsage} [--all] [--strict] [--json]`,
  });
  const { all, json, strict } = opts;
  return {
    all, json, strict, project: await requireProject(opts, input), version: meta.pkg?.version ?? 'unknown',
  };
}

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'project'|'version'>} options
 * @returns {Promise<Reconciliation>}
 */
async function doTheWork ({ project: resolved, version }) {
  return reconcileProject(await readProject(resolved, { version }));
}

/**
 * The edits that would settle it, one for each way it can be.
 *
 * @param {string} root
 * @param {Disagreement} disagreement
 * @param {Map<string,string>} revisions
 * @returns {string[]}
 */
function editLines (root, disagreement, revisions) {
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
  const names = [...new Set(evidence.flatMap(({ at: said }) => {
    if ('revision' in said) return revisions.get(said.revision.toLowerCase()) ?? [];
    return 'url' in said ? said.url : [];
  }))];
  const answers = names.map(name => `'${name.replaceAll("'", "''")} <what is left>'`);
  const [old, ...others] = unmatched;
  return [
    `    If it is done:    ${place}, status: completed`,
    ...(old !== undefined && !others.length && names.length === 1
      ? [plainText(`    If that answer still holds:  ${place}, answered: change ${old.split(/\s/)[0]} to ${names[0]}`)]
      : []),
    // A claim in a file has no name to answer it by. It can be corrected where it stands.
    ...(answers.length ? [plainText(`    If work is left:  ${place}, add to answered: [${answers.join(', ')}]`)] : []),
  ];
}

/**
 * @param {string} root
 * @param {Disagreement} disagreement
 * @param {Map<string,string>} revisions
 * @returns {string[]}
 */
function disagreementLines (root, disagreement, revisions) {
  const heading = plainText(`  ${disagreement.id} is ${disagreement.status}`);
  if (disagreement.kind === 'closed-early') {
    return [
      heading,
      ...disagreement.waitsFor.map(({ id, status }) => plainText(`    but depends on ${id}, which is ${status}`)),
      ...disagreement.openChildren.map(({ id, status }) => plainText(`    but contains ${id}, which is ${status}`)),
      ...editLines(root, disagreement, revisions),
    ];
  }
  return [
    heading,
    ...disagreement.evidence.map(entry => `    but ${evidenceLabel(root, entry, revisions)}`),
    ...(disagreement.ambiguous ?? []).map(answer =>
      plainText(`    This answer matches several commits. Use a longer revision: ${answer}`)),
    ...(disagreement.unmatched ?? []).map(answer =>
      plainText(`    It answers something that was not found. The commit may have been squashed, rebased or mistyped: ${answer}`)),
    ...editLines(root, disagreement, revisions),
  ];
}

/**
 * The ONLY place that writes.
 *
 * @param {Reconciliation} workResult
 * @param {Pick<CommandContext, 'all'|'json'|'project'|'strict'>} context
 * @returns {void}
 * @throws {ResultError} under `--strict`, when something disagrees or was not looked at
 */
function formatWorkResult (workResult, { all, json, project: { root }, strict }) {
  const {
    compared, coverage, disagreements, errors, messages, settled, unavailable, unmerged, warnings,
  } = workResult;
  for (const message of new Set([...warnings, ...errors])) warn(message);

  const isUnsure = !compared.length || unavailable.length > 0 || errors.length > 0 || warnings.length > 0 ||
    coverage.some(({ state }) => state !== 'complete');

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
    // A suggested answer must distinguish even the revisions hidden without --all.
    /** @type {Map<string, Evidence[]>} */
    const byTask = new Map();
    for (const claim of [...disagreements, ...settled, ...unmerged]) {
      if (claim.kind === 'claimed-done') byTask.set(claim.id, [...byTask.get(claim.id) ?? [], ...claim.evidence]);
    }
    const names = (/** @type {string} */ id) => revisionNames(byTask.get(id) ?? []);
    /** @type {string[]} */
    const lines = [];
    if (disagreements.length) {
      lines.push(`Disagrees (${disagreements.length})`, ...disagreements.flatMap(entry => disagreementLines(root, entry, names(entry.id))), '');
    }
    const hidden = [
      { doubts: settled, heading: 'Answered in the task', state: 'is still' },
      { doubts: unmerged, heading: 'Not merged yet', state: 'is' },
    ].filter(({ doubts }) => doubts.length);
    for (const { doubts, heading, state } of all ? hidden : []) {
      lines.push(`${heading} (${doubts.length})`);
      for (const { evidence, id, status } of doubts) {
        const revisions = names(id);
        lines.push(plainText(`  ${id} ${state} ${status}`), ...evidence.map(entry => `    ${evidenceLabel(root, entry, revisions)}`));
      }
      lines.push('');
    }
    // An incomplete comparison cannot establish agreement.
    if (compared.length) lines.push(`${disagreements.length || isUnsure ? 'Compared' : 'Nothing disagrees. Compared'} with: ${compared.map(name => plainText(name)).join(', ')}`);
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

  if (unavailable.length) {
    process.exitCode = 1;
    return;
  }
  if (strict && (disagreements.length || isUnsure)) throw new ResultError('something disagrees, or was not looked at');
}
