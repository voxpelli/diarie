/**
 * `diarie validate` — the integrity gate.
 *
 * Four passes: structural (required fields, enums, unique ids), dep-graph
 * (dangling deps, orphan parents, cycles via Kahn), status-transition sanity, and
 * the test-ratchet (a completed task should state how you knew it was done).
 *
 * Exit codes carry meaning:
 *   0  the store is clean (INCLUDING an empty store — that is a real answer)
 *   1  no store here (ENOSTORE) — an InputError, via requireRoot
 *   2  the store exists and is INVALID — a ResultError; the errors are the output
 *
 * Four parts — see `commands/ready.js` for the shape and why `doTheWork` is exported.
 * Note the two distinct channels the WorkResult keeps apart: `warnings` are the
 * linter's, and belong in the ANSWER (stdout, and the `--json` payload); `notices` are
 * asides about the store's shape, and belong on stderr. Collapsing them would put a
 * lint warning somewhere `--json` consumers cannot see it.
 */

import { peowly } from 'peowly';

import { outputFlags, projectFlags, requireRoot } from '../flags/index.js';
import { jsonOut, textOut, warn } from '../format.js';
import { loadProject } from '../project.js';
import { ResultError } from '../utils/errors.js';

const flags = /** @satisfies {import('peowly').AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
});

/** @type {import('peowly-commands').CliCommand} */
export const validate = {
  description: 'Check the task store for dangling deps, bad enums, and cycles',

  async run (argv, meta, { parentName }) {
    const input = setupCommand(`${parentName} validate`, validate.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {boolean} json
 * @property {string[]} [sources]
 * @property {string} root
 */

/**
 * @param {string} name
 * @param {string} description
 * @param {string[]} args
 * @param {import('peowly-commands').CliMeta} meta
 * @returns {CommandContext}
 */
function setupCommand (name, description, args, meta) {
  const { flags: opts } = peowly({
    ...meta,
    args,
    description,
    name,
    options: flags,
    usage: '[--json]',
  });

  return { json: opts.json, ...requireRoot(opts) };
}

/**
 * @typedef WorkResult
 * @property {string[]} errors Fatal: the store is invalid. Includes YAML parse failures.
 * @property {string[]} warnings The linter's — part of the answer, not an aside.
 * @property {string[]} notices Asides about the store's shape (stderr only).
 * @property {number} fileCount
 */

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'root'|'sources'>} options
 * @returns {Promise<WorkResult>}
 */
export async function doTheWork (options) {
  const { validation } = await loadProject({ ...options, extensions: [] });
  return validation;
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} workResult
 * @param {Pick<CommandContext, 'json'>} context
 * @returns {void}
 * @throws {ResultError} when the store is invalid
 */
function formatWorkResult ({ errors, fileCount, notices, warnings }, { json }) {
  for (const message of notices) warn(message);

  if (json) {
    jsonOut({ clean: errors.length === 0, errors, warnings });
  } else {
    if (warnings.length) textOut('Warnings:\n' + warnings.map(w => `  ~ ${w}`).join('\n') + '\n');
    if (errors.length) textOut('Task validation failed:\n\n' + errors.map(e => `  - ${e}`).join('\n') + `\n\n${errors.length} error(s).`);
    // An EMPTY store validating clean is correct and worth saying plainly — it is
    // an ABSENT store that is an error, and requireRoot already caught that.
    else textOut(`Task validation passed (${fileCount} file(s)).`);
  }

  if (errors.length) throw new ResultError('invalid store');
}
