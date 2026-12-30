/**
 * `diarie validate` — the integrity gate.
 *
 * Four passes: structural (required fields, enums, unique ids), dep-graph
 * (dangling deps, orphan parents, blocking cycles), status-transition sanity, and
 * the test-ratchet (a completed task should state how you knew it was done).
 *
 * Exit codes carry meaning:
 *   0  the store is clean (INCLUDING an empty store — that is a real answer)
 *   1  no store here (ENOSTORE) — an InputError, via requireProject
 *   2  the store exists and is INVALID — a ResultError; the errors are the output
 *
 * Four parts — see `commands/ready.js` for the shape and why `doTheWork` is exported.
 * Notices are informational. Keep them alongside warnings and errors in
 * the answer, even when validation succeeds.
 */

import { peowly } from 'peowly';

import { excerptLines, jsonReport, textOut } from '../format.js';
import { lintResolved } from '../lint.js';
import { ResultError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  outputFlags, projectFlags, projectUsage, requireProject,
} from '../flags/index.js';

/** @import { LintResult } from '../extensions-contract-types.d.ts' */
/** @import { ResolvedProject } from '../project.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
});

/** @type {CliCommand} */
export const validate = {
  description: 'Check selected sources, graph integrity and project rules',

  async run (argv, meta, { parentName }) {
    const input = await setupCommand(`${parentName} validate`, validate.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {boolean} json
 * @property {ResolvedProject} project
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
    usage: `${projectUsage} [--json]`,
  });

  return { json: opts.json, project: await requireProject(opts, input) };
}

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'project'>} options
 * @returns {Promise<LintResult>}
 */
export async function doTheWork ({ project }) {
  return lintResolved(project);
}

/**
 * The ONLY place that writes.
 *
 * @param {LintResult} workResult
 * @param {Pick<CommandContext, 'json'>} context
 * @returns {void}
 * @throws {ResultError} when the store is invalid
 */
function formatWorkResult ({ errors, excerpts, fileCount, incomplete, notices, warnings }, { json }) {
  const clean = errors.length === 0 && !incomplete?.length;
  if (json) {
    jsonReport({
      clean,
      errors,
      warnings,
      ...(notices.length && { notices }),
      ...(incomplete?.length && { incomplete }),
      ...(excerpts?.length && { excerpts }),
    });
  } else {
    if (notices.length) textOut('Notices:', ...notices.map(message => plainText(`  • ${message}`)));
    if (warnings.length) textOut('Warnings:\n' + warnings.map(w => plainText(`  ~ ${w}`)).join('\n') + '\n');
    if (errors.length) textOut('Task validation failed:\n\n' + errors.map(e => plainText(`  - ${e}`)).join('\n') + `\n\n${errors.length} error(s).`);
    if (excerpts?.length) textOut(...excerptLines(excerpts));
    // An EMPTY store validating clean is correct and worth saying plainly — it is
    // an ABSENT store that is an error, and requireProject already caught that.
    if (incomplete?.length) textOut('Validation incomplete:\n' + incomplete.map(reason => plainText(`  - ${reason}`)).join('\n'));
    if (clean) textOut(`Task validation passed (${fileCount} file(s)).`);
  }

  if (!clean) throw new ResultError('validation failed or is incomplete');
}
