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

import { peowly } from 'peowly';

import { computeStats } from '../project-compute.js';
import { readProject } from '../project.js';
import { formatStats } from '../ready.js';
import { incompleteLines, sourceLink } from '../source-links.js';
import { InputError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  outputFlags, projectFlags, projectUsage, requireProject, staleFlags, validateStaleFlags,
} from '../flags/index.js';
import {
  jsonOut, problemLines, textOut, warn,
} from '../format.js';

/** @import { Coverage } from '../extensions-contract-types.d.ts' */
/** @import { ResolvedProject } from '../project.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...staleFlags,
  sections: {
    description: 'Include open and checked counts by file and heading path',
    type: 'boolean',
    'default': false,
  },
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
 * @property {ResolvedProject} project
 * @property {boolean} sections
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
  const { flags: opts, input } = peowly({
    ...meta,
    args,
    description,
    name,
    options: flags,
    usage: `${projectUsage} [--sections | --stale] [--days <n>] [--json]`,
  });

  // The `--days` coercion is a pure, exported validator living beside its own flag
  // declaration (`lib/flags/staleness.js`) — the kind of coercion that fails silently,
  // hence the kind worth testing without a process.
  const { days, stale } = validateStaleFlags(opts);

  if (stale && opts.sections) throw new InputError('--sections cannot be combined with --stale', undefined, 'EUSAGE');
  return { days, json: opts.json, project: await requireProject(opts, input), sections: opts.sections, stale };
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
 * @param {Pick<CommandContext, 'days'|'project'>} context
 * @returns {Promise<WorkResult>}
 */
export async function doTheWork ({ days, project: resolved }) {
  const project = await readProject(resolved, { contributions: false });
  return { summary: computeStats(project, days), coverage: project.coverage, errors: project.validation.errors, warnings: project.warnings };
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} workResult
 * @param {Pick<CommandContext, 'json'|'project'|'sections'|'stale'>} context
 * @returns {void}
 */
function formatWorkResult ({ coverage, errors, summary, warnings }, { json, project: { root }, sections, stale }) {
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
    return textOut(...(summary.stale.length ? summary.stale.map(id => plainText(`  ${id}`)) : ['  (none)']), ...problems);
  }

  // `warnings` APPENDED, so the pinned key order stays intact for consumers that parse it.
  // Without it a malformed row is counted in `total` while every `byStatus` bucket reads 0 —
  // present in the sum, absent from every answer — and the only sentence saying so goes to stderr,
  // which no `--json` consumer reads.
  if (json) {
    const { sections: groups, ...counts } = summary;
    jsonOut({
      ...counts,
      ...(sections && groups && { sections: groups }),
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
    if (sections) {
      if (!summary.sections) textOut('No checklist selected.');
      else if (!summary.sections.length) textOut('No checklist items found. Run `diarie how` to see what was left out.');
      else {
        for (const { checked, headings, open, source } of summary.sections) {
          const label = headings.length ? ` — ${plainText(headings.join(' / '))}` : '';
          textOut(`  ${open} open  ${checked} checked  ${sourceLink(root, source)}${label}`);
        }
      }
    }
    if (problems.length) textOut(...problems);
  }
}
