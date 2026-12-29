/**
 * Checks for extension authors, published as `diarie/extensions/testing`. They hold an extension to
 * what `extensions/CONTRACT.md` asks of it, and work with any test runner.
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { prettifyError, ZodError } from 'zod';

import { parseSnapshot } from './extensions-contract.js';
import { frozenCopy, withDeadline } from './extensions-limit.js';
import { extensionPackage } from './extensions-packages.js';
import { projectSnapshots } from './extensions-projection.js';
import {
  contributionParser, parseAbout, parseHow, parseLintResult,
} from './extensions-checks.js';

/**
 * @import {
 *   ContributorOutput,
 *   ExtensionContext,
 *   ExtensionPlugin,
 *   Fact,
 *   Snapshot,
 * } from './extensions-contract-types.d.ts'
 */
/** @import { ChecklistItem, Task } from './extensions.js' */

/**
 * @typedef CheckContext
 * @property {string} root A project that the extension can read.
 * @property {unknown} [settings] What a project's config would have for it.
 * @property {string} [version]
 * @property {readonly Task[]} [tasks] What it is told that the project states.
 * @property {readonly ChecklistItem[]} [items]
 * @property {readonly Fact[]} [facts]
 * @property {number} [timeout] Milliseconds to wait for each hook. 30 seconds by default.
 * @property {number} [abortTimeout] Milliseconds to stop within once told to. 5 seconds by default.
 */

/**
 * @param {unknown} err
 * @returns {string}
 */
function reason (err) {
  return err instanceof ZodError ? prettifyError(err) : String(err);
}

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
    problems.push(`${label}: ${reason(err)}`);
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
 * @param {ExtensionPlugin<unknown>} extension
 * @param {CheckContext} context
 * @param {string[]} problems
 * @returns {Promise<Snapshot|undefined>}
 */
async function checkSnapshots (extension, { abortTimeout = 5000, root, settings, timeout, version }, problems) {
  const { readSnapshot } = extension;
  if (!readSnapshot) return;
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

  const snapshot = await attempt(problems, 'readSnapshot()', timeout, read);
  if (snapshot) {
    const stated = [...snapshot.facts.map(({ at }) => at), ...snapshot.diagnostics.flatMap(({ at }) => at ?? [])];
    const files = new Set(stated.flatMap(at => 'file' in at ? at.file : []));
    for (const file of files) {
      if (!existsSync(resolve(root, file))) problems.push(`readSnapshot(): names the file ${file}, which is not in the project`);
    }
    const again = await attempt(problems, 'readSnapshot() again', timeout, read);
    if (again && !isDeepStrictEqual(snapshot, again)) problems.push('readSnapshot(): two reads of the same project differ');

    const { lintSnapshot } = extension;
    const linted = lintSnapshot &&
      await attempt(problems, 'lintSnapshot()', timeout, async signal => parseSnapshot(await lintSnapshot.call(extension, context(signal))));
    if (linted && !isDeepStrictEqual(snapshot.facts, linted.facts)) problems.push('lintSnapshot(): states other facts than readSnapshot()');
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

  if (!await stops(signal => readSnapshot.call(extension, context(signal)), abortTimeout)) {
    problems.push('readSnapshot(): keeps running after its signal is aborted');
  }
  return snapshot;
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
  { abortTimeout = 5000, facts, items, root, settings, tasks, timeout, version },
  snapshot,
  problems
) {
  const { contribute } = extension;
  if (!contribute) return;
  const own = projectSnapshots(snapshot ? [snapshot] : []);
  const stated = frozenCopy({
    snapshot,
    facts: facts ?? own.facts,
    items: items ?? own.items,
    tasks: tasks ?? own.tasks,
  });
  const parseContribution = contributionParser(stated.facts);
  /**
   * @param {AbortSignal} signal
   * @returns {Promise<ContributorOutput>}
   */
  const run = async signal => parseContribution(await contribute.call(extension, {
    ...stated, root, settings, signal, version,
  }));

  const output = await attempt(problems, 'contribute()', timeout, run);
  if (output) {
    const again = await attempt(problems, 'contribute() again', timeout, run);
    if (again && !isDeepStrictEqual(output, again)) problems.push('contribute(): two answers about the same project differ');
  }
  if (!await stops(run, abortTimeout)) {
    problems.push('contribute(): keeps running after its signal is aborted');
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
  if (!extension.readSnapshot && !extension.contribute) problems.push('has neither readSnapshot() nor contribute()');
  if (context.settings !== undefined && !parseSettings) problems.push('has no parseSettings(), so it takes no settings');
  const settings = parseSettings && context.settings !== undefined
    ? await attempt(problems, 'parseSettings()', timeout, signal => parseSettings.call(extension, context.settings, { root, signal }))
    : undefined;
  if (problems.length) return problems;
  const checked = { ...context, settings };
  const snapshot = await checkSnapshots(extension, checked, problems);
  await checkContributions(extension, checked, snapshot, problems);
  const base = { root, settings, version };
  if (how) await attempt(problems, 'how()', timeout, async signal => parseHow(await how.call(extension, { ...base, signal })));
  if (lintTasks) await attempt(problems, 'lintTasks()', timeout, async signal => parseLintResult(await lintTasks.call(extension, { ...base, signal })));
  return problems;
}
