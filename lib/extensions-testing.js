/**
 * Checks for extension authors, published as `diarie/extensions/testing`. They hold an extension to
 * what `extensions/CONTRACT.md` asks of it, and work with any test runner.
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { prettifyError, ZodError } from 'zod';

import { parseAbout, parseHow, parseLintResult } from './extensions-checks.js';
import { parseContribution, parseSnapshot } from './extensions-contract.js';
import { frozenCopy } from './extensions-limit.js';
import { extensionPackage } from './extensions-packages.js';

/**
 * @import {
 *   ExtensionContext,
 *   ExtensionPlugin,
 *   Fact,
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
 * @param {() => T|Promise<T>} check
 * @returns {Promise<T|undefined>}
 */
async function attempt (problems, label, check) {
  try {
    return await check();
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
 * @returns {Promise<void>}
 */
async function checkSnapshots (extension, { abortTimeout = 5000, root, settings, version }, problems) {
  const { readSnapshot } = extension;
  if (!readSnapshot) return;
  /**
   * @param {Partial<ExtensionContext<unknown>>} [overrides]
   * @returns {ExtensionContext<unknown>}
   */
  const context = overrides => ({ root, settings, version, signal: new AbortController().signal, ...overrides });

  const snapshot = await attempt(problems, 'readSnapshot()', async () => parseSnapshot(await readSnapshot.call(extension, context())));
  if (snapshot) {
    const stated = [...snapshot.facts.map(({ at }) => at), ...snapshot.diagnostics.flatMap(({ at }) => at ?? [])];
    const files = new Set(stated.flatMap(at => 'file' in at ? at.file : []));
    for (const file of files) {
      if (!existsSync(resolve(root, file))) problems.push(`readSnapshot(): names the file ${file}, which is not in the project`);
    }
    const again = await attempt(problems, 'readSnapshot() again', async () => parseSnapshot(await readSnapshot.call(extension, context())));
    if (again && !isDeepStrictEqual(snapshot, again)) problems.push('readSnapshot(): two reads of the same project differ');

    const { lintSnapshot } = extension;
    const linted = lintSnapshot &&
      await attempt(problems, 'lintSnapshot()', async () => parseSnapshot(await lintSnapshot.call(extension, context())));
    if (linted && !isDeepStrictEqual(snapshot.facts, linted.facts)) problems.push('lintSnapshot(): states other facts than readSnapshot()');
  }

  // Unreadable is not empty, so "I read everything and found nothing" is the one wrong answer.
  const missing = join(root, 'no-such-directory');
  const claimsAll = await (async () => parseSnapshot(await readSnapshot.call(extension, context({ root: missing }))))()
    .then(({ coverage }) => coverage.every(({ state }) => state === 'complete'), () => false);
  if (claimsAll) problems.push('readSnapshot(): claims complete coverage of a project that does not exist');

  if (!await stops(signal => readSnapshot.call(extension, context({ signal })), abortTimeout)) {
    problems.push('readSnapshot(): keeps running after its signal is aborted');
  }
}

/**
 * @param {ExtensionPlugin<unknown>} extension
 * @param {CheckContext} context
 * @param {string[]} problems
 * @returns {Promise<void>}
 */
async function checkContributions (
  extension,
  { abortTimeout = 5000, facts = [], items = [], root, settings, tasks = [], version },
  problems
) {
  const { contribute } = extension;
  if (!contribute) return;
  const { signal } = new AbortController();
  const context = { root, settings, version, ...frozenCopy({ tasks, items, facts }), signal };

  const output = await attempt(problems, 'contribute()', async () => parseContribution(await contribute.call(extension, context)));
  if (output) {
    const again = await attempt(problems, 'contribute() again', async () => parseContribution(await contribute.call(extension, context)));
    if (again && !isDeepStrictEqual(output, again)) problems.push('contribute(): two answers about the same project differ');
  }
  if (!await stops(next => contribute.call(extension, { ...context, signal: next }), abortTimeout)) {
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
  await attempt(problems, 'displayName, description or url', () => parseAbout(extension));
  const { how, lintTasks, parseSettings } = extension;
  if (!extension.readSnapshot && !extension.contribute) problems.push('has neither readSnapshot() nor contribute()');
  if (context.settings !== undefined && !parseSettings) problems.push('has no parseSettings(), so it takes no settings');
  const settings = parseSettings && context.settings !== undefined
    ? await attempt(problems, 'parseSettings()', () => parseSettings.call(extension, context.settings, { root: context.root }))
    : undefined;
  const checked = { ...context, settings };
  await checkSnapshots(extension, checked, problems);
  await checkContributions(extension, checked, problems);
  const base = { root: context.root, settings, version: context.version, signal: new AbortController().signal };
  if (how) await attempt(problems, 'how()', async () => parseHow(await how.call(extension, base)));
  if (lintTasks) await attempt(problems, 'lintTasks()', async () => parseLintResult(await lintTasks.call(extension, base)));
  return problems;
}
