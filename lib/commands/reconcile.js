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

import { isDeepStrictEqual } from 'node:util';

import { peowly } from 'peowly';

// The Diarium edit renderer, not a physical store directory.
// ast-grep-ignore: no-hardcoded-tracker-dir
import { diariumEdits } from '../extensions/diarium/edits.js';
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
/** @import { Blocker, Disagreement, Reconciliation } from '../reconcile.js' */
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
  const { at, key } = disagreement;
  if (!at) return [];
  if ('url' in at) return [`    See ${plainText(at.url)}`];
  const place = `${sourceLink(root, at)}${key ? `, ${plainText(key.id)}` : ''}`;
  return diariumEdits(place, disagreement, revisions) ?? [`    See ${place}`];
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
    /**
     * @param {string} verb
     * @param {Blocker} other
     * @returns {string}
     */
    const reason = (verb, { id, status, via }) => {
      const links = via.flatMap(({ at }) => {
        if (isDeepStrictEqual(at, disagreement.at)) return [];
        return 'url' in at ? plainText(at.url) : sourceLink(root, at);
      });
      return plainText(`    but ${verb} ${id}, which is ${status}`) + (links.length ? ` — ${[...new Set(links)].join(', ')}` : '');
    };
    return [
      heading,
      ...disagreement.waitsFor.map(other => reason('depends on', other)),
      ...disagreement.openChildren.map(other => reason('contains', other)),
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
    compared, coverage, disagreements, errors, graphTaskCount, messages, settled, unavailable, unmerged, warnings,
  } = workResult;
  for (const message of new Set([...warnings, ...errors])) warn(message);

  const isUnsure = !compared.length || unavailable.length > 0 || errors.length > 0 || warnings.length > 0 ||
    coverage.some(({ state }) => state !== 'complete');

  if (json) {
    jsonOut({
      graphTaskCount,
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
    if (graphTaskCount === 0) lines.push('No graph tasks read.');
    if (compared.length) {
      const agreement = graphTaskCount && !disagreements.length && !isUnsure;
      lines.push(`${agreement ? 'Nothing disagrees. ' : ''}Compared with: ${compared.map(name => plainText(name)).join(', ')}`);
    } else if (graphTaskCount !== undefined) {
      lines.push('No additional evidence was compared. Select a source with --extension <name>.');
    }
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
