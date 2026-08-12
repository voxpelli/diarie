/**
 * `diarie stats` — summary counts.
 *
 * PINNED JSON SHAPE:
 *   {total, ready, blocked, stale[], malformedDates[], byStatus, byPriority, byType}
 *
 * Pinned for HUMANS, DIFFS and BYTES — the headline counts read before the breakdowns, and a
 * store's stats diff cleanly against yesterday's. It is NOT a positional contract: parse by
 * NAME. New keys are APPENDED, never inserted (`warnings` already rides at the end for exactly
 * that reason). The pin is `computeStats — the pinned key order` in `test/ready.spec.js`; this
 * comment claimed a pin before one existed, which is how the literal got alphabetised unnoticed.
 *
 * `--stale` reports in_progress tasks not touched in N days. It is deliberately
 * in_progress-scoped: a pending task that has sat for a year is a backlog, not a
 * problem. A CLAIMED task that has sat for a month is an abandoned claim.
 *
 * Four parts — see `commands/ready.js` for the shape and why `doTheWork` is exported.
 */

import { peowly } from 'peowly';

import { jsonOut, textOut, warn } from '../format.js';
import { computeStats, formatStats } from '../ready.js';
import { loadTasksWithWarnings } from '../store/load-tasks.js';
import {
  outputFlags, requireRoot, staleFlags, storeFlags, validateStaleFlags,
} from '../flags/index.js';

/**
 * @import { AnyFlags } from 'peowly'
 * @import { CliCommand, CliMeta } from 'peowly-commands'
 */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...storeFlags,
  ...staleFlags,
});

/** @type {CliCommand} */
export const stats = {
  description: 'Summary counts: totals, ready, blocked, stale claims',

  async run (argv, meta, { parentName }) {
    const input = setupCommand(`${parentName} stats`, stats.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {number} days
 * @property {boolean} json
 * @property {string} root
 * @property {boolean} stale
 */

/**
 * @param {string} name
 * @param {string} description
 * @param {string[]} args
 * @param {CliMeta} meta
 * @returns {CommandContext}
 */
function setupCommand (name, description, args, meta) {
  const { flags: opts } = peowly({
    ...meta,
    // No positionals — see `commands/ready.js` for why, and for the peowly mechanics.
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

  return { days, json: opts.json, root: requireRoot(opts.root), stale };
}

/**
 * @typedef WorkResult
 * @property {ReturnType<typeof computeStats>} summary
 * @property {string[]} warnings
 */

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'days'|'root'>} context
 * @returns {Promise<WorkResult>}
 */
export async function doTheWork ({ days, root }) {
  const { tasks, warnings } = await loadTasksWithWarnings(root);

  return {
    summary: computeStats(tasks, days),
    warnings,
  };
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} workResult
 * @param {Pick<CommandContext, 'json'|'stale'>} context
 * @returns {void}
 */
function formatWorkResult ({ summary, warnings }, { json, stale }) {
  for (const message of warnings) warn(message);

  if (stale) {
    // `warnings` here TOO. This early return sat four lines above the comment below explaining why
    // warnings must be appended — and skipped it. `stats --stale --json` answered `{"stale": []}`
    // with exit 0 against a store `validate` exits 2 on, which is the founding defect wearing the
    // one flag a sprint-review agent actually passes (`stats --stale --days 60 --json`).
    if (json) return jsonOut(warnings.length ? { stale: summary.stale, warnings } : { stale: summary.stale });
    return textOut(summary.stale.length ? summary.stale.map(id => `  ${id}`).join('\n') : '  (none)');
  }

  // `warnings` APPENDED, so the pinned key order stays intact for consumers that parse it.
  // Without it a malformed row is counted in `total` while every `byStatus` bucket reads 0 —
  // present in the sum, absent from every answer — and the only sentence saying so goes to stderr,
  // which no `--json` consumer reads.
  if (json) jsonOut(warnings.length ? { ...summary, warnings } : summary);
  else textOut(formatStats(summary));
}
