/**
 * Checks for extension authors, published as `diarie/extensions/testing`. They hold an extension to
 * what `extensions/CONTRACT.md` asks of it, and work with any test runner.
 */

import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { parseSnapshot } from './extensions-contract.js';
import { describeFailure } from './extensions-errors.js';
import { frozenCopy, withDeadline } from './extensions-limit.js';
import { extensionPackage } from './extensions-packages.js';
import { projectSnapshots } from './extensions-projection.js';
import {
  contributionParser, parseAbout, parseHow, parseLintResult, validateExtension,
} from './extensions-checks.js';

/**
 * @import {
 *   ContributorContext,
 *   ContributorOutput,
 *   ExtensionContext,
 *   ExtensionPlugin,
 *   Snapshot,
 * } from './extensions-contract-types.d.ts'
 */

/**
 * @typedef CheckContext
 * @property {string} root A project that the extension can read.
 * @property {Array<Snapshot['coverage'][number]['state']>} [expectedCoverage] Expected states in source order for this fixture.
 * @property {unknown} [settings] What a project's config would have for it.
 * @property {string} [version]
 * @property {ContributorContext['tasks']} [tasks] What it is told that the project states.
 * @property {ContributorContext['items']} [items]
 * @property {ContributorContext['facts']} [facts]
 * @property {number} [timeout] Milliseconds to wait for each hook. 30 seconds by default.
 * @property {number} [abortTimeout] Milliseconds to stop within once told to. 5 seconds by default.
 */

/**
 * @template T
 * @param {string[]} problems
 * @param {string} label
 * @param {number|undefined} timeout
 * @param {(signal:AbortSignal) => T|Promise<T>} check
 * @returns {Promise<T|undefined>}
 */
async function attempt (problems, label, timeout, check) {
  try {
    return await withDeadline(check, timeout);
  } catch (err) {
    problems.push(`${label}: ${describeFailure(err).message}`);
  }
}

/**
 * Whether a call ends, either way, soon after it is told to stop.
 *
 * @param {(signal: AbortSignal) => unknown} call
 * @param {number} timeout
 * @returns {Promise<boolean>}
 */
async function stops (call, timeout) {
  const controller = new AbortController();
  const settled = (async () => call(controller.signal))().then(() => true, () => true);
  controller.abort(new Error('told to stop'));
  /** @type {NodeJS.Timeout|undefined} */
  let timer;
  /** @type {Promise<false>} */
  const late = new Promise(resolve => { timer = setTimeout(() => resolve(false), timeout); });
  try {
    return await Promise.race([settled, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Compare the parsed answers so a hook that reuses its output object
 * cannot also change the first answer when we ask again.
 *
 * @template T
 * @param {string[]} problems
 * @param {string} hook
 * @param {CheckContext} context
 * @param {(signal:AbortSignal) => Promise<T>} run
 * @returns {Promise<T|undefined>}
 */
async function checkAnswers (problems, hook, { abortTimeout = 5000, timeout }, run) {
  const first = await attempt(problems, hook, timeout, run);
  if (first === undefined) return;
  const again = await attempt(problems, `${hook} again`, timeout, run);
  if (again !== undefined && !isDeepStrictEqual(first, again)) {
    problems.push(`${hook}: two answers about the same project differ`);
  }
  if (!await stops(run, abortTimeout)) problems.push(`${hook}: keeps running after its signal is aborted`);
  return first;
}

/**
 * Inspect each distinct citation once per hook. Missing paths, directories
 * and filesystem errors are fixture problems, not failures of the checker.
 *
 * @param {string[]} problems
 * @param {string} hook
 * @param {string} root
 * @param {string[]} files
 */
function checkFiles (problems, hook, root, files) {
  for (const file of new Set(files)) {
    try {
      if (statSync(resolve(root, file), { throwIfNoEntry: false })?.isFile()) continue;
      problems.push(`${hook}: names the file ${file}, which is not a file in the project`);
    } catch (cause) {
      problems.push(`${hook}: cannot inspect the file ${file}: ${describeFailure(cause).message}`);
    }
  }
}

/**
 * @param {Snapshot} snapshot
 * @returns {string[]}
 */
function snapshotFiles (snapshot) {
  const stated = [...snapshot.facts.map(({ at }) => at), ...snapshot.diagnostics.flatMap(({ at }) => at ?? [])];
  return stated.flatMap(at => 'file' in at ? at.file : []);
}

/**
 * @param {ExtensionPlugin<unknown>} extension
 * @param {CheckContext} checked
 * @param {string[]} problems
 * @returns {Promise<{snapshot?:Snapshot|undefined, validation?:Snapshot|undefined}>}
 */
async function checkSnapshots (extension, checked, problems) {
  const { root, settings, timeout, version } = checked;
  const { readSnapshot } = extension;
  if (!readSnapshot) {
    if (checked.expectedCoverage) problems.push('expectedCoverage requires readSnapshot()');
    return {};
  }
  /**
   * @param {AbortSignal} signal
   * @returns {ExtensionContext<unknown>}
   */
  const context = signal => ({ root, settings, version, signal });
  /**
   * @param {AbortSignal} signal
   * @returns {Promise<Snapshot>}
   */
  const read = async signal => parseSnapshot(await readSnapshot.call(extension, context(signal)));

  const snapshot = await checkAnswers(problems, 'readSnapshot()', checked, read);
  let validation = snapshot;
  if (snapshot) {
    if (checked.expectedCoverage && !isDeepStrictEqual(checked.expectedCoverage, snapshot.coverage.map(entry => entry.state))) {
      problems.push(`readSnapshot(): expected coverage ${checked.expectedCoverage.join(', ')}, got ${snapshot.coverage.map(entry => entry.state).join(', ')}`);
    }
    checkFiles(problems, 'readSnapshot()', root, snapshotFiles(snapshot));
    const { lintSnapshot } = extension;
    if (lintSnapshot) {
      validation = await checkAnswers(problems, 'lintSnapshot()', checked, async signal =>
        parseSnapshot(await lintSnapshot.call(extension, context(signal))));
      if (validation) checkFiles(problems, 'lintSnapshot()', root, snapshotFiles(validation));
      if (validation && !isDeepStrictEqual(snapshot.coverage, validation.coverage)) problems.push('lintSnapshot(): states different coverage than readSnapshot()');
      if (validation && !isDeepStrictEqual(snapshot.facts, validation.facts)) problems.push('lintSnapshot(): states other facts than readSnapshot()');
    }
  }

  // Unreadable is not empty, so "I read everything and found nothing" is the one wrong answer.
  const missing = join(root, 'no-such-directory');
  const claimsAll = await attempt(problems, 'readSnapshot() on a missing project', timeout, async signal => {
    try {
      const result = await readSnapshot.call(extension, { ...context(signal), root: missing });
      return parseSnapshot(result).coverage.every(({ state }) => state === 'complete');
    } catch {
      return false;
    }
  });
  if (claimsAll) problems.push('readSnapshot(): claims complete coverage of a project that does not exist');

  return { snapshot, validation };
}

/**
 * @param {CheckContext} context
 * @param {Snapshot|undefined} snapshot
 * @returns {Pick<ContributorContext, 'facts'|'items'|'tasks'|'snapshot'>}
 */
function statedFor ({ facts, items, tasks }, snapshot) {
  const own = projectSnapshots(snapshot ? [snapshot] : []);
  return frozenCopy({
    snapshot,
    facts: facts ?? own.facts,
    items: items ?? own.items,
    tasks: tasks ?? own.tasks,
  });
}

/**
 * @param {ExtensionPlugin<unknown>} extension
 * @param {CheckContext} context
 * @param {Snapshot|undefined} snapshot
 * @param {string[]} problems
 * @returns {Promise<void>}
 */
async function checkContributions (
  extension,
  context,
  snapshot,
  problems
) {
  const { contribute } = extension;
  if (!contribute) return;
  const { root, settings, version } = context;
  const stated = statedFor(context, snapshot);
  const parseContribution = contributionParser(stated.facts);
  /**
   * @param {AbortSignal} signal
   * @returns {Promise<ContributorOutput>}
   */
  const run = async signal => parseContribution(await contribute.call(extension, {
    ...stated, root, settings, signal, version,
  }));

  const output = await checkAnswers(problems, 'contribute()', context, run);
  if (output) {
    checkFiles(problems, 'contribute()', root, [
      ...(output.reminders ?? []).map(({ source }) => source.file),
      ...(output.observations ?? []).flatMap(({ at }) => 'file' in at ? at.file : []),
    ]);
  }
}

/**
 * Hold an extension to the contract. It is called several times, against a project it can read.
 *
 * ```js
 * assert.deepEqual(await checkExtension(extension, { root }), []);
 * ```
 *
 * @param {ExtensionPlugin<unknown>} extension
 * @param {CheckContext} context
 * @returns {Promise<string[]>} What is wrong with it. Empty when nothing is.
 */
export async function checkExtension (extension, context) {
  /** @type {string[]} */
  const problems = [];
  if (typeof extension.name !== 'string' || extensionPackage(extension.name) === undefined) {
    problems.push(`name: "${extension.name}" cannot be the name of a package such as diarie-foo`);
  }
  const { root, timeout, version } = context;
  await attempt(problems, 'displayName, description or url', timeout, () => parseAbout(extension));
  const { how, lintTasks, parseSettings } = extension;
  try {
    validateExtension(extension);
  } catch (err) {
    problems.push(describeFailure(err).message.replace(/^TypeError: /, ''));
  }
  if (context.settings !== undefined && !parseSettings) problems.push('has no parseSettings(), so it takes no settings');
  const settings = parseSettings && context.settings !== undefined
    ? await attempt(problems, 'parseSettings()', timeout, signal => parseSettings.call(extension, context.settings, { root, signal }))
    : undefined;
  if (problems.length) return problems;
  const checked = { ...context, settings };
  const { snapshot, validation } = await checkSnapshots(extension, checked, problems);
  await checkContributions(extension, checked, snapshot, problems);
  const base = { root, settings, version };
  if (how) {
    const guidance = await checkAnswers(problems, 'how()', checked, async signal => parseHow(await how.call(extension, { ...base, signal })));
    if (guidance) {
      checkFiles(problems, 'how()', root, [
        ...(guidance.files ?? []),
        ...guidance.limitations.flatMap(({ locations }) => (locations ?? []).map(({ file }) => file)),
      ]);
    }
  }
  if (lintTasks) {
    const stated = statedFor(checked, validation);
    const report = await checkAnswers(problems, 'lintTasks()', checked, async signal =>
      parseLintResult(await lintTasks.call(extension, { ...base, ...stated, signal })));
    if (report?.excerpts) checkFiles(problems, 'lintTasks()', root, report.excerpts.map(({ file }) => file));
  }
  return problems;
}
