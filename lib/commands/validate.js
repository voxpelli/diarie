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

import { extensionFlags, selectExtensions } from '../flags/extensions.js';
import { outputFlags, projectFlags, requireRoot } from '../flags/index.js';
import { jsonOut, textOut, warn } from '../format.js';
import { lintProject } from '../lint.js';
import { ResultError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';

/** @import { LintResult, SourcePlugin } from '../extensions-contract-types.d.ts' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...extensionFlags,
});

/** @type {CliCommand} */
export const validate = {
  description: 'Validate the selected sources and extension diagnostics',

  async run (argv, meta, { parentName }) {
    const input = await setupCommand(`${parentName} validate`, validate.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {string[]|undefined} [extensions]
 * @property {boolean} json
 * @property {Array<string|SourcePlugin>} [sources]
 * @property {string} root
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
    usage: '[--source <source>] [--extension <name> | --no-extensions] [--json]',
  });

  return { json: opts.json, ...await requireRoot(opts), extensions: selectExtensions(opts) };
}

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'root'|'sources'|'extensions'>} options
 * @returns {Promise<LintResult>}
 */
export async function doTheWork (options) {
  return lintProject(options);
}

/**
 * The ONLY place that writes.
 *
 * @param {LintResult} workResult
 * @param {Pick<CommandContext, 'json'>} context
 * @returns {void}
 * @throws {ResultError} when the store is invalid
 */
function formatWorkResult ({ errors, fileCount, incomplete, notices, warnings }, { json }) {
  for (const message of notices) warn(message);

  const clean = errors.length === 0 && !incomplete?.length;
  if (json) {
    jsonOut({ clean, errors, warnings, ...(incomplete?.length && { incomplete }) });
  } else {
    if (warnings.length) textOut('Warnings:\n' + warnings.map(w => plainText(`  ~ ${w}`)).join('\n') + '\n');
    if (errors.length) textOut('Task validation failed:\n\n' + errors.map(e => plainText(`  - ${e}`)).join('\n') + `\n\n${errors.length} error(s).`);
    // An EMPTY store validating clean is correct and worth saying plainly — it is
    // an ABSENT store that is an error, and requireRoot already caught that.
    if (incomplete?.length) textOut('Validation incomplete:\n' + incomplete.map(reason => plainText(`  - ${reason}`)).join('\n'));
    if (clean) textOut(`Task validation passed (${fileCount} file(s)).`);
  }

  if (!clean) throw new ResultError('validation failed or is incomplete');
}
