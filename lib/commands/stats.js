/**
 * `diarie stats` — summary counts.
 *
 * The counts and date lists come from computeStats. An in-progress task
 * without a usable date cannot be classified as recent or stale.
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
import { dateLines, formatStats } from '../ready.js';
import { readProblems } from '../source-diagnostics.js';
import { incompleteLines, sourceLink } from '../source-links.js';
import { InputError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  outputFlags, projectFlags, projectUsage, requireProject, staleFlags, validateStaleFlags,
} from '../flags/index.js';
import {
  jsonReport, problemFields, problemLines, textOut,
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
  description: 'Count checklist items, ready tasks, blockers and stale claims',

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
 * @typedef {ReturnType<typeof readProblems> & { summary:ReturnType<typeof computeStats>, coverage:Coverage[] }} WorkResult
 */

/**
 * Do the work and RETURN it. Prints nothing.
 *
 * @param {Pick<CommandContext, 'days'|'project'>} context
 * @returns {Promise<WorkResult>}
 */
export async function doTheWork ({ days, project: resolved }) {
  const project = await readProject(resolved, { contributions: false });
  return { summary: computeStats(project, days), coverage: project.coverage, ...readProblems(project) };
}

/**
 * The ONLY place that writes.
 *
 * @param {WorkResult} result
 * @param {Pick<CommandContext, 'json'|'project'|'sections'|'stale'>} context
 * @returns {void}
 */
function formatWorkResult (result, { json, project: { root }, sections, stale }) {
  const { coverage, summary } = result;
  const problems = [...incompleteLines(coverage), ...problemLines(result)];

  if (stale) {
    const { graphTaskCount, malformedDates, missingDates } = summary;
    const inProgress = summary.byStatus.in_progress;
    if (json) {
      return jsonReport({
        stale: summary.stale,
        graphTaskCount,
        inProgress,
        missingDates,
        malformedDates,
        coverage,
        ...problemFields(result),
      });
    }
    const lines = summary.stale.map(id => plainText(`  ${id}`));
    if (graphTaskCount === undefined) lines.push('No task graph selected. Checklists do not record active claims.');
    else if (!graphTaskCount) lines.push('No graph tasks read.');
    else if (!inProgress) lines.push('No in-progress tasks.');
    else if (!lines.length) {
      const dated = inProgress - missingDates.length - malformedDates.length;
      lines.push(`In progress: ${inProgress}. With usable dates: ${dated}. Stale: 0.`);
    }
    return textOut(...lines, ...dateLines(summary), ...problems);
  }

  if (json) {
    const { sections: groups, ...counts } = summary;
    jsonReport({
      ...counts,
      ...(sections && groups && { sections: groups }),
      ...(coverage.length && { coverage }),
      ...problemFields(result),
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
