/**
 * `diarie ready` — what can be worked on right now.
 *
 * Project reads combine two kinds of answer. The graph partition in
 * `../ready.js` checks prerequisites, containment and identity. The
 * checklist in `../project-compute.js` offers unchecked items for review.
 *
 * The default view partitions work by readiness. A status filter selects
 * rows from each source kind. Both keep diagnostics alongside the results.
 *
 * FOUR PARTS (peowly-commands' shape — `example/complete/commands/single/index.js`):
 * `run()` holds no logic; `setupCommand` parses; `doTheWork` RETURNS DATA and never
 * prints; `formatWorkResult` is the only writer. The third part is the point — it is
 * what makes the work assertable in-process, with no spawn and no stdout capture.
 * `doTheWork` is exported for exactly that reason (the reference keeps it internal,
 * but the reference does not unit-test it).
 */

import { peowly } from 'peowly';

import { worthChecking } from '../evidence.js';
import { computeReady, filterProject } from '../project-compute.js';
import { readProject } from '../project.js';
import { readProblems } from '../source-diagnostics.js';
import { InputError, ResultError } from '../utils/errors.js';
import { plainText } from '../utils/plain-text.js';
import {
  filterFlags, outputFlags, projectFlags, projectUsage, requireProject, validateFilterFlags,
} from '../flags/index.js';
import {
  jsonReport, problemFields, problemLines, textOut,
} from '../format.js';
import {
  attentionLine, blockedLine, line,
} from '../ready.js';
import {
  checklistLines, contributionLines, coverageLines, doubtLines, emptyChecklistHint,
} from '../source-links.js';

/** @import { Coverage } from '../extensions-contract-types.d.ts' */
/** @import { Doubt } from '../evidence.js' */
/** @import { Contribution } from '../extensions.js' */
/** @import { ResolvedProject } from '../project.js' */
/** @import { Status } from '../schema.js' */
/** @import { CliCommand, CliMeta } from 'peowly-commands' */
/** @import { AnyFlags } from 'peowly' */

const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  ...projectFlags,
  ...filterFlags,
  blocked: {
    description: 'Show graph blockers and tasks needing attention',
    type: 'boolean',
    'default': false,
  },
  strict: {
    description: 'Exit 2 on incomplete work sources, warnings, errors or tasks needing attention',
    type: 'boolean',
    'default': false,
  },
});

/** @type {CliCommand} */
export const ready = {
  description: 'List open checklist items and ready graph tasks',

  async run (argv, meta, { parentName }) {
    const name = `${parentName} ready`;

    const input = await setupCommand(name, ready.description, argv, meta);
    const workResult = await doTheWork(input);

    formatWorkResult(workResult, input);
  },
};

/**
 * @typedef CommandContext
 * @property {ResolvedProject} project
 * @property {string} [version]
 * @property {boolean} blocked
 * @property {Status|undefined} filter
 * @property {boolean} json
 * @property {boolean} strict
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
    // `--strict` was missing here for its whole life, and that was not merely a docs gap: it was
    // dead under `--filter`, so the usage string was accidentally honest.
    usage: `${projectUsage} [--filter <status> | --blocked] [--strict] [--json]`,
  });

  // ORDER IS LOAD-BEARING: the store resolves BEFORE the filter is validated.
  //
  // On a double fault (`--filter bogus --root /nowhere`) the caller learns the store is
  // MISSING, with the `{code: 'ENOSTORE'}` a consumer branches on — not that its status
  // string was bad. ENOSTORE is the distinction this whole tracker exists to keep
  // ("a missing store is an error, never an empty backlog"), so it outranks a typo.
  //
  // `stats` resolves in the opposite order, and that asymmetry is likewise preserved
  // rather than tidied: both orders predate this refactor, and a refactor that quietly
  // reorders errors is not a refactor. Change either one deliberately, or not at all.
  const project = await requireProject(opts, input);

  // The status guard is a pure, exported validator living beside its own flag
  // declaration (`lib/flags/filter.js`), so the two cannot drift apart.
  const { filter } = validateFilterFlags(opts);
  if (opts.blocked && filter !== undefined) throw new InputError('--blocked cannot be combined with --filter', undefined, 'EUSAGE');

  return {
    blocked: opts.blocked,
    filter,
    json: opts.json,
    project,
    version: meta.pkg?.version ?? 'unknown',
    strict: opts.strict,
  };
}

/**
 * @typedef {ReturnType<typeof readProblems> & {unsound:boolean}} Diagnostics
 * @typedef {{mode:'filter',selection:ReturnType<typeof filterProject>,unsound:boolean}} FilterResult
 * @typedef {Diagnostics & {coverage:Coverage[],mode:'partition',partition:ReturnType<typeof computeReady>,ambiguous:boolean,nothingRead:boolean,contributions:Contribution[],doubts:Doubt[]}} PartitionResult
 */

const NOTHING_READ = 'Nothing to check off was found, done or not.';

/**
 * An empty list has no source links to reveal the scope of the search.
 * Incomplete sources already have their own explanation below the list.
 *
 * @param {Coverage[]} coverage
 * @returns {string[]}
 */
function searchedLines (coverage) {
  return coverage.flatMap(entry => entry.state === 'complete'
    ? [plainText(`Searched ${entry.scope} — ${entry.claim}`)]
    : []);
}

/**
 * Whether missing part of it could mean missing work. Evidence is only ever a hint, so a shallow
 * clone with less of it is no reason for `--strict` to refuse.
 *
 * @param {Contribution} entry
 * @returns {boolean}
 */
function statesWork ({ observations, reminders }) {
  return reminders !== undefined || observations === undefined;
}

/**
 * @param {Pick<CommandContext, 'filter'|'project'|'version'> & {blocked?: boolean}} options
 * @returns {Promise<FilterResult|PartitionResult>}
 */
export async function doTheWork ({ blocked, filter, project: resolved, version }) {
  // Status and blocker queries need only what sources state.
  const project = await readProject(resolved, { contributions: !filter && !blocked, version });
  const { contributions, coverage, items, tasks, validation, warnings } = project;
  const incomplete = warnings.length > 0 || validation.errors.length > 0 ||
    coverage.some(entry => entry.state !== 'complete');
  if (filter !== undefined) {
    const selection = filterProject(project, filter);
    return { mode: 'filter', selection, unsound: incomplete || selection.attention.length > 0 };
  }
  const partition = computeReady(project);
  const ambiguous = partition.ready.length === 0 && partition.blocked.length > 0;
  const unsound = incomplete || partition.needsAttention.length > 0 || partition.blocked.some(t => t.attention?.length) ||
    contributions.some(entry => statesWork(entry) && entry.coverage?.some(part => part.state !== 'complete'));
  const common = { coverage, unsound, ...readProblems(project) };
  // Otherwise a plan in prose, or in a list without checkboxes, looks like finished work.
  const nothingRead = partition.items !== undefined && !items.length && !tasks.length;
  return { ...common, mode: 'partition', partition, ambiguous, nothingRead, contributions, doubts: blocked ? [] : worthChecking(project) };
}

/**
 * A pending epic can need a decision without having any blockers.
 * Never claim to know the state of every row after a partial read.
 *
 * @param {PartitionResult} result
 * @param {boolean} blocked
 * @param {boolean} json
 * @returns {string|undefined}
 */
function partitionHint ({ ambiguous, coverage, nothingRead, partition, unsound }, blocked, json) {
  if (blocked && !partition.graphTaskCount) {
    return partition.graphTaskCount === undefined
      ? 'No task graph selected. Checklists do not declare blockers.'
      : 'No graph tasks read.';
  }
  if (nothingRead) {
    return json
      ? NOTHING_READ + ' Run `diarie how` to see what was left out.'
      : emptyChecklistHint(NOTHING_READ, coverage);
  }
  if (!ambiguous) return;
  return unsound
    ? 'No ready graph tasks found. Check the blockers and diagnostics.'
    : 'All pending tasks are blocked. Check dependencies and active claims.';
}

/**
 * @param {Awaited<ReturnType<typeof doTheWork>>} result
 * @param {CommandContext} context
 * @returns {void}
 */
function formatWorkResult (result, { blocked, json, project: { root }, strict }) {
  const { unsound } = result;

  if (result.mode === 'filter') {
    const { attention, coverage, hint, items, searched, status, tasks } = result.selection;
    if (json) jsonReport(result.selection);
    else {
      const lines = [...tasks.map(t => line(t)), ...checklistLines(root, items)];
      if (!lines.length) {
        lines.push(`No matches for ${status} (graph tasks: ${searched.tasks}, checklist items: ${searched.items}).`);
        if (!searched.tasks && !searched.items) lines.push(emptyChecklistHint(NOTHING_READ, coverage));
        lines.push(...searchedLines(coverage));
      }
      textOut(
        ...lines,
        ...(hint ? [hint] : []),
        ...attention.map(({ id, reason }) => plainText(`  ${id} needs attention: ${reason}`)),
        ...coverageLines(coverage), ...problemLines(result.selection)
      );
    }
  } else {
    const { contributions, coverage, doubts, partition } = result;
    const hint = partitionHint(result, blocked, json);
    if (json) {
      jsonReport({
        ...(!blocked && { ready: partition.ready }),
        blocked: partition.blocked,
        needsAttention: partition.needsAttention,
        graphTaskCount: partition.graphTaskCount,
        ...(!blocked && partition.items && { items: partition.items }),
        ...(contributions.length && { contributions }),
        ...(doubts.length && { worthChecking: doubts }),
        ...(coverage.length && { coverage }),
        ...(hint && { hint }),
        ...problemFields(result),
      });
    } else {
      const lines = blocked ? partition.blocked.map(t => blockedLine(t)) : partition.ready.map(t => line(t));
      const empty = !lines.length && (blocked || !partition.items?.length);
      if (!blocked && partition.items) {
        lines.push(`Open candidates (${partition.items.length})`);
        if (partition.items.length) lines.push('', ...checklistLines(root, partition.items));
      }
      if (!lines.length && (!blocked || partition.graphTaskCount)) {
        lines.push(blocked ? '  (no blocked tasks)' : '  (no ready tasks)');
      }
      if (hint) lines.push(hint);
      lines.push(
        ...(empty ? searchedLines(coverage) : []),
        ...partition.needsAttention.map(t => attentionLine(t)),
        ...(blocked ? [] : partition.blocked.filter(t => t.attention?.length).map(t => blockedLine(t))),
        ...contributionLines(root, contributions),
        ...doubtLines(root, doubts),
        ...coverageLines(coverage),
        ...problemLines(result)
      );
      textOut(lines.join('\n'));
    }
    // A hook failed to run. Strict mode must not replace that failure with a verdict.
    if (contributions.some(entry => entry.error !== undefined)) {
      process.exitCode = 1;
      return;
    }
  }
  if (strict && unsound) throw new ResultError('the store is not sound');
}
