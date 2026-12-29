/**
 * Extensions that misbehave, on purpose or not. None of them may change, delay or take down the
 * answer that the sources gave.
 */

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { howProject, lintProject, loadProject } from 'diarie';
import { parseContribution, parseSnapshot } from 'diarie/extensions';

import { computeReady } from '../../lib/project-compute.js';

/** @import { ContributorPlugin, Snapshot, SourcePlugin } from 'diarie/extensions' */

const root = tmpdir();
const at = { file: 'work.yml', start: 1, end: 1, unit: 'line' };

/**
 * @param {string} name
 * @param {Record<string, unknown>} [overrides]
 * @returns {Snapshot}
 */
function snapshot (name, overrides) {
  return parseSnapshot({
    protocol: 1,
    provider: name,
    scope: name,
    facts: [{
      kind: 'declaration',
      entity: 'task',
      key: { namespace: name, id: 'A' },
      payload: { title: 'Real work', status: 'pending', type: 'task' },
      at,
    }],
    diagnostics: [],
    coverage: [{ scope: name, claim: 'all', state: 'complete' }],
    ...overrides,
  });
}

/** @type {SourcePlugin} */
const work = { name: 'work', readSnapshot: async () => snapshot('work') };

/**
 * Stands in for an extension written without types.
 *
 * @param {unknown} output
 * @returns {ContributorPlugin}
 */
function returning (output) {
  /** @type {ContributorPlugin} */
  const extension = { name: 'odd', contribute: async () => ({}) };
  Reflect.set(extension, 'contribute', async () => output);
  return extension;
}

test('a contributor cannot change what is ready', async () => {
  /** @type {string[]} */
  const refused = [];
  /** @type {ContributorPlugin} */
  const meddler = {
    name: 'meddler',
    async contribute ({ facts, items, tasks }) {
      for (const change of [
        () => Reflect.apply(Array.prototype.push, tasks, [{ id: 'x/EVIL', deps: [], status: 'pending', type: 'task' }]),
        () => Object.assign(tasks[0] ?? {}, { status: 'completed' }),
        () => Reflect.apply(Array.prototype.push, tasks[0]?.deps, ['x/EVIL']),
        () => Reflect.apply(Array.prototype.push, items, [{}]),
        () => Object.assign(facts[0] ?? {}, { kind: 'relation' }),
      ]) {
        try { change(); } catch (err) { refused.push(String(err)); }
      }
      return {};
    },
  };
  const project = await loadProject({ root, sources: [work], extensions: [meddler] });
  assert.equal(refused.length, 5);
  assert.deepEqual(computeReady(project).ready.map(({ id }) => id), ['work/A']);
  assert.equal(project.facts[0]?.kind, 'declaration');
});

test('a contribution of the wrong shape is reported beside an intact answer', async () => {
  for (const output of [
    undefined, 'text', [], { due: 'abc' }, { due: [{}] }, { coverage: 'x' }, { coverage: [{ state: 'great' }] },
    { messages: [1] }, { error: 'spoofed' }, { name: 'someone-else' }, { ready: ['x/EVIL'] },
  ]) {
    const project = await loadProject({ root, sources: [work], extensions: [returning(output)] });
    const [entry] = project.contributions;
    assert.equal(entry?.name, 'odd');
    assert.equal(entry?.error && 'code' in entry && entry.code, 'EEXTENSION', JSON.stringify(output));
    assert.equal(computeReady(project).ready.length, 1);
  }
  assert.throws(() => parseContribution({ unknownFutureField: true }), /unrecognized/i);
});

/**
 * @param {object} fields Set on the error that the contributor throws.
 * @returns {Promise<string|undefined>}
 */
async function codeOf (fields) {
  const extension = {
    name: 'failing',
    /** @returns {Promise<never>} */
    async contribute () { throw Object.assign(new Error('no'), fields); },
  };
  const { contributions: [entry] } = await loadProject({ root, sources: [work], extensions: [extension] });
  return entry?.error === undefined ? undefined : entry.code;
}

/** @returns {never} */
function boom () {
  throw new Error('boom');
}

/** @returns {Promise<never>} */
function forever () {
  return new Promise(() => {});
}

test('a contributor names its own failure code, but not one from the operating system', async () => {
  assert.equal(await codeOf({ code: 'EOWN' }), 'EOWN');
  assert.equal(await codeOf({ code: 'ENOENT', syscall: 'open' }), 'EEXTENSION');
  assert.equal(await codeOf({ code: 'not a code' }), 'EEXTENSION');
  assert.equal(await codeOf({}), 'EEXTENSION');
});

test('a contributor whose check fails leaves validation incomplete, never passed', async () => {
  for (const lintTasks of [boom, () => {}, () => ({ errors: 'none' })]) {
    const extension = returning({});
    Reflect.set(extension, 'lintTasks', lintTasks);
    const report = await lintProject({ root, sources: [work], extensions: [extension] });
    assert.match(report.incomplete?.join('\n') ?? '', /^odd: its check failed/);
  }
});

test('guidance that fails is contained for a contributor and fatal for a source', async () => {
  const report = await howProject({ root, sources: [work], extensions: [{ ...returning({}), how: boom }] });
  assert.deepEqual(report.extensions, [{ name: 'odd', error: 'Error: boom' }]);
  await assert.rejects(howProject({ root, sources: [{ ...work, how: boom }], extensions: [] }), { code: 'EREAD' });
  const junk = { ...work };
  Reflect.set(junk, 'how', () => 'hi');
  await assert.rejects(howProject({ root, sources: [junk], extensions: [] }), { code: 'ECONFIG' });
});

test('an extension that never answers is given up on, and told so', async () => {
  /** @type {AbortSignal[]} */
  const signals = [];
  const extension = {
    name: 'slow',
    /**
     * @param {{signal:AbortSignal}} context
     * @returns {Promise<never>}
     */
    contribute ({ signal }) {
      signals.push(signal);
      return forever();
    },
  };
  const project = await loadProject({ root, sources: [work], extensions: [extension], timeout: 20 });
  assert.match(project.contributions[0]?.error ?? '', /no answer within 20 ms/);
  assert.equal(signals[0]?.aborted, true);
  assert.equal(computeReady(project).ready.length, 1);

  await assert.rejects(
    loadProject({ root, sources: [{ name: 'slow', readSnapshot: forever }], extensions: [], timeout: 20 }),
    { code: 'EREAD', message: /source "slow".*no answer within 20 ms/ }
  );
});

test('a source that throws is unreadable, and one that answers wrongly is misconfigured', async () => {
  await assert.rejects(
    loadProject({ root, sources: [work, { name: 'broken', readSnapshot: async () => boom() }], extensions: [] }),
    { code: 'EREAD', message: /Cannot read source "broken": Error: boom/ }
  );
  const wrong = { ...work };
  Reflect.set(wrong, 'readSnapshot', async () => ({ ...snapshot('work'), extra: true }));
  await assert.rejects(
    loadProject({ root, sources: [wrong], extensions: [] }),
    { code: 'ECONFIG', message: /"work" returned an invalid answer:\n.*Unrecognized key: "extra"/ }
  );
});
