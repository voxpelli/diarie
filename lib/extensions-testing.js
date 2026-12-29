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
 *   ContributorPlugin,
 *   Fact,
 *   SourceContext,
 *   SourcePlugin,
 * } from './extensions-contract-types.d.ts'
 */
/** @import { ChecklistItem, Task } from './extensions.js' */

/**
 * @typedef CheckContext
 * @property {string} root A project that the extension can read.
 * @property {string} [source] The selector it is given as a source. Its own name by default.
 * @property {string} [version]
 * @property {readonly Task[]} [tasks] What a contributor is told the sources stated.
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
 * @param {SourcePlugin} extension
 * @param {CheckContext} context
 * @param {string[]} problems
 * @returns {Promise<void>}
 */
async function checkSource (extension, { abortTimeout = 5000, root, source = extension.name, version }, problems) {
  /**
   * @param {Partial<SourceContext>} [overrides]
   * @returns {SourceContext}
   */
  const context = overrides => ({ root, source, version, signal: new AbortController().signal, ...overrides });

  const snapshot = await attempt(problems, 'readSnapshot()', async () => parseSnapshot(await extension.readSnapshot(context())));
  if (snapshot) {
    const stated = [...snapshot.facts.map(({ at }) => at), ...snapshot.diagnostics.flatMap(({ at }) => at ?? [])];
    const files = new Set(stated.flatMap(at => 'file' in at ? at.file : []));
    for (const file of files) {
      if (!existsSync(resolve(root, file))) problems.push(`readSnapshot(): names the file ${file}, which is not in the project`);
    }
    const again = await attempt(problems, 'readSnapshot() again', async () => parseSnapshot(await extension.readSnapshot(context())));
    if (again && !isDeepStrictEqual(snapshot, again)) problems.push('readSnapshot(): two reads of the same project differ');

    const { lintSnapshot } = extension;
    const linted = lintSnapshot &&
      await attempt(problems, 'lintSnapshot()', async () => parseSnapshot(await lintSnapshot.call(extension, context())));
    if (linted && !isDeepStrictEqual(snapshot.facts, linted.facts)) problems.push('lintSnapshot(): states other facts than readSnapshot()');
  }

  // Unreadable is not empty, so "I read everything and found nothing" is the one wrong answer.
  const missing = join(root, 'no-such-directory');
  const claimsAll = await (async () => parseSnapshot(await extension.readSnapshot(context({ root: missing }))))()
    .then(({ coverage }) => coverage.every(({ state }) => state === 'complete'), () => false);
  if (claimsAll) problems.push('readSnapshot(): claims complete coverage of a project that does not exist');

  if (!await stops(signal => extension.readSnapshot(context({ signal })), abortTimeout)) {
    problems.push('readSnapshot(): keeps running after its signal is aborted');
  }

  const { detect, how } = extension;
  if (detect) {
    const found = await attempt(problems, 'detect()', () => detect.call(extension, context()));
    if (found !== undefined && typeof found !== 'boolean') problems.push('detect(): did not answer true or false');
  }
  if (how) await attempt(problems, 'how()', async () => parseHow(await how.call(extension, context())));
}

/**
 * @param {ContributorPlugin} extension
 * @param {CheckContext} context
 * @param {string[]} problems
 * @returns {Promise<void>}
 */
async function checkContributor (
  extension,
  { abortTimeout = 5000, facts = [], items = [], root, source, tasks = [], version },
  problems
) {
  const { signal } = new AbortController();
  const sources = source === undefined ? [] : [source];
  const context = { root, version, ...frozenCopy({ sources, tasks, items, facts }), signal };

  const output = await attempt(problems, 'contribute()', async () => parseContribution(await extension.contribute(context)));
  if (output) {
    const again = await attempt(problems, 'contribute() again', async () => parseContribution(await extension.contribute(context)));
    if (again && !isDeepStrictEqual(output, again)) problems.push('contribute(): two answers about the same project differ');
  }
  if (!await stops(next => extension.contribute({ ...context, signal: next }), abortTimeout)) {
    problems.push('contribute(): keeps running after its signal is aborted');
  }

  const { how, lintTasks } = extension;
  // A source's own check has covered `how()` when the extension is both.
  if (how && !('readSnapshot' in extension)) {
    await attempt(problems, 'how()', async () => parseHow(await how.call(extension, { root, signal })));
  }
  if (lintTasks) {
    await attempt(problems, 'lintTasks()', async () => parseLintResult(await lintTasks.call(extension, { root, sources, signal })));
  }
}

/**
 * Hold an extension to the contract. It is called several times, against a project it can read.
 *
 * ```js
 * assert.deepEqual(await checkExtension(extension, { root }), []);
 * ```
 *
 * @param {ContributorPlugin|SourcePlugin} extension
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
  const isSource = 'readSnapshot' in extension;
  const isContributor = 'contribute' in extension;
  if (!isSource && !isContributor) problems.push('has neither readSnapshot() nor contribute()');
  if (isSource) await checkSource(extension, context, problems);
  if (isContributor) await checkContributor(extension, context, problems);
  return problems;
}
