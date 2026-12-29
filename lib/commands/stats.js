/**
 * `diarie stats` — summary counts.
 *
 * PINNED JSON SHAPE (consumers parse it positionally — a sprint-review agent, for one):
 *   {total, ready, blocked, stale[], malformedDates[], byStatus, byPriority, byType,
 *    needsAttention}
 *
 * `--stale` reports in_progress tasks not touched in N days. It is deliberately
 * in_progress-scoped: a pending task that has sat for a year is a backlog, not a
 * problem. A CLAIMED task that has sat for a month is an abandoned claim.
 *
 * Four parts — see `commands/ready.js` for the shape and why `doTheWork` is exported.
 */

import { stripVTControlCharacters } from 'node:util';

import { peowly } from 'peowly';

import {
  jsonOut, problemLines, textOut, warn,
} from '../format.js';
import { computeStats } from '../project-compute.js';
import { loadProject } from '../project.js';
import { formatStats } from '../ready.js';
import { incompleteLines } from '../source-links.js';
import {
  outputFlags, projectFlags, requireRoot, staleFlags, validateStaleFlags,
} from '../flags/index.js';

/** @import { Coverage } from '../extensions-contract-types.d.ts' */
/** @import { SourceExtension } from '../extensions.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...staleFlags,
});

/** @type {CliCommand} */
export const stats = {
  description: 'Summary counts: totals, ready, blocked, stale claims',

  async run (argv, meta, { parentName }) {
    const input = await setupCommand(`${parentName} stats`, stats.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {number} days
 * @property {boolean} json
 * @property {Array<string|SourceExtension>} [sources]
 * @property {string} root
 * @property {boolean} stale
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
    usage: '[--stale] [--days <n>] [--json]',
  });

  // The `--days` coercion is a pure, exported validator living beside its own flag
  // declaration (`lib/flags/staleness.js`) — the kind of coercion that fails silently,
  // hence the kind worth testing without a process.
  const { days, stale } = validateStaleFlags(opts);

  return { days, json: opts.json, ...await requireRoot(opts), stale };
}

/**
 * @typedef WorkResult
 * @property {ReturnType<typeof computeStats>} summary
 * @property {string[]} errors
 * @property {string[]} warnings
 * @property {Coverage[]} coverage
 */

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'days'|'root'|'sources'>} context
 * @returns {Promise<WorkResult>}
 */
export async function doTheWork ({ days, ...options }) {
  const project = await loadProject({ ...options, extensions: [] });
  return { summary: computeStats(project, days), coverage: project.coverage, errors: project.validation.errors, warnings: project.warnings };
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} workResult
 * @param {Pick<CommandContext, 'json'|'stale'>} context
 * @returns {void}
 */
function formatWorkResult ({ coverage, errors, summary, warnings }, { json, stale }) {
  for (const message of new Set([...warnings, ...errors])) warn(message);
  const problems = [...incompleteLines(coverage), ...problemLines({ errors, warnings })];

  if (stale) {
    // `warnings` here TOO. This early return sat four lines above the comment below explaining why
    // warnings must be appended — and skipped it. `stats --stale --json` answered `{"stale": []}`
    // with exit 0 against a store `validate` exits 2 on, which is the founding defect wearing the
    // one flag a sprint-review agent actually passes (`stats --stale --days 60 --json`).
    if (json) {
      return jsonOut({
        stale: summary.stale,
        ...(coverage.some(entry => entry.state !== 'complete') && { coverage }),
        ...(warnings.length && { warnings }),
        ...(errors.length && { errors }),
      });
    }
    return textOut(...(summary.stale.length ? summary.stale.map(id => stripVTControlCharacters(`  ${id}`)) : ['  (none)']), ...problems);
  }

  // `warnings` APPENDED, so the pinned key order stays intact for consumers that parse it.
  // Without it a malformed row is counted in `total` while every `byStatus` bucket reads 0 —
  // present in the sum, absent from every answer — and the only sentence saying so goes to stderr,
  // which no `--json` consumer reads.
  if (json) {
    jsonOut({
      ...summary,
      ...(coverage.length && { coverage }),
      ...(warnings.length && { warnings }),
      ...(errors.length && { errors }),
    });
  } else {
    if (summary.candidates !== undefined && !summary.checklist) {
      textOut(`total ${summary.total}  open candidates ${summary.candidates}  checked ${summary.total - summary.candidates}`);
    } else {
      const checklist = summary.checklist
        ? `checklist ${summary.checklist.total}  open candidates ${summary.checklist.open}  checked ${summary.checklist.checked}`
        : '';
      textOut(formatStats(summary) + (checklist ? `${checklist}\n` : ''));
    }
    if (problems.length) textOut(...problems);
  }
}
