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

/** @import { ExtensionPlugin, Snapshot } from 'diarie/extensions' */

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

/** @type {ExtensionPlugin} */
const work = { name: 'work', readSnapshot: async () => snapshot('work') };

/**
 * Stands in for an extension written without types.
 *
 * @param {unknown} output
 * @returns {ExtensionPlugin}
 */
function returning (output) {
  /** @type {ExtensionPlugin} */
  const extension = { name: 'odd', contribute: async () => ({}) };
  Reflect.set(extension, 'contribute', async () => output);
  return extension;
}

test('a contributor cannot change what is ready', async () => {
  /** @type {string[]} */
  const refused = [];
  /** @type {ExtensionPlugin} */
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
  const project = await loadProject({ root, only: [work, meddler] });
  assert.equal(refused.length, 5);
  assert.deepEqual(computeReady(project).ready.map(({ id }) => id), ['work/A']);
  assert.equal(project.facts[0]?.kind, 'declaration');
});

test('a dual-role extension can reuse its own data without changing the accepted snapshot', async () => {
  const data = snapshot('work');
  const [task] = data.facts;
  assert.ok(task?.kind === 'declaration');
  /** @type {string[]} */
  const labels = [];
  task.payload.labels = labels;
  const project = await loadProject({
    root,
    only: [{
      name: 'work',
      readSnapshot: async () => data,
      async contribute () {
        labels.push('epic');
        data.facts.length = 0;
        return { messages: ['reused'] };
      },
    }],
  });
  assert.deepEqual(project.contributions[0]?.messages, ['reused']);
  assert.deepEqual(computeReady(project).ready.map(({ id }) => id), ['work/A']);
  assert.equal(project.snapshots[0]?.facts.length, 1);
});

test('lint checks the facts as received even when a later hook reuses their array', async () => {
  const data = snapshot('work');
  const report = await lintProject({
    root,
    only: [{
      name: 'work',
      readSnapshot: async () => data,
      lintSnapshot: async () => data,
      lintTasks () {
        data.facts.push(...data.facts);
        return { errors: [], warnings: [], notices: [], fileCount: 0 };
      },
    }],
  });
  assert.equal(data.facts.length, 2);
  assert.deepEqual(report.errors, []);
});

test('a contribution of the wrong shape is reported beside an intact answer', async () => {
  for (const output of [
    undefined, 'text', [], { reminders: 'abc' }, { reminders: [{}] }, { coverage: 'x' }, { coverage: [{ state: 'great' }] },
    { messages: [1] }, { error: 'spoofed' }, { name: 'someone-else' }, { ready: ['x/EVIL'] },
  ]) {
    const project = await loadProject({ root, only: [work, returning(output)] });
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
  const { contributions: [entry] } = await loadProject({ root, only: [work, extension] });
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
    const report = await lintProject({ root, only: [work, extension] });
    assert.match(report.incomplete?.join('\n') ?? '', /^odd: its check failed/);
  }
});

test('guidance that fails is contained for a contributor and fatal for a source', async () => {
  const report = await howProject({ root, only: [work, { ...returning({}), how: boom }] });
  assert.deepEqual(report.extensions.slice(1), [{ name: 'odd', provides: ['information'], code: 'EEXTENSION', error: 'Error: boom' }]);
  await assert.rejects(howProject({ root, only: [{ ...work, how: boom }] }), { code: 'EREAD' });
  const junk = { ...work };
  Reflect.set(junk, 'how', () => 'hi');
  await assert.rejects(howProject({ root, only: [junk] }), { code: 'ECONFIG' });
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
  const project = await loadProject({ root, only: [work, extension], timeout: 20 });
  assert.match(project.contributions[0]?.error ?? '', /no answer within 20 ms/);
  assert.equal(signals[0]?.aborted, true);
  assert.equal(computeReady(project).ready.length, 1);

  await assert.rejects(
    loadProject({ root, only: [{ name: 'slow', readSnapshot: forever }], timeout: 20 }),
    { code: 'EREAD', message: /tasks of "slow".*no answer within 20 ms/ }
  );
});

test('a time limit too long for a timer is no shorter than others', async () => {
  /** @type {ExtensionPlugin} */
  const slow = {
    name: 'slow',
    async readSnapshot () {
      await new Promise(resolve => { setTimeout(resolve, 50); });
      return snapshot('slow');
    },
  };
  for (const timeout of [Infinity, 2_147_483_648]) {
    const { tasks } = await loadProject({ root, only: [slow], timeout });
    assert.equal(tasks.length, 1);
  }
});

test('a source that throws is unreadable, and one that answers wrongly is misconfigured', async () => {
  await assert.rejects(
    loadProject({ root, only: [work, { name: 'broken', readSnapshot: async () => boom() }] }),
    { code: 'EREAD', message: /Cannot read the tasks of "broken": boom\. To go without it, .*--only$/ }
  );
  const wrong = { ...work };
  Reflect.set(wrong, 'readSnapshot', async () => ({ ...snapshot('work'), extra: true }));
  await assert.rejects(
    loadProject({ root, only: [wrong] }),
    { code: 'ECONFIG', message: /"work" gave an invalid answer:\n.*Unrecognized key: "extra"/ }
  );
});

/**
 * @param {string} nativeId
 * @param {object} [overrides]
 * @returns {object}
 */
const checkbox = (nativeId, overrides) => ({
  kind: 'observation',
  role: 'checklist',
  nativeId,
  payload: { title: nativeId, checked: false, headings: [], links: [], issueRefs: [] },
  at,
  ...overrides,
});

/**
 * @param {Record<string, unknown>} overrides
 * @returns {() => Snapshot}
 */
const read = overrides => () => snapshot('odd', overrides);

test('a snapshot must say what it covers and where, without inventing it', () => {
  assert.throws(read({ coverage: [] }), /Say what was read/);
  assert.throws(read({ facts: [checkbox('1', { at: { ...at, start: 9, end: 2 } })] }), /must not end before it starts/);
  assert.throws(read({ facts: [checkbox('1', { at: { ...at, start: 0, end: 0 } })] }), /counted from 1/);
  assert.throws(read({ facts: [checkbox('1'), checkbox('1')] }), /Repeated nativeId/);
  assert.doesNotThrow(read({ facts: [checkbox('1', { at: { file: 'work.yml' } })] }));
});

test('an item about a task that does not exist is an error', async () => {
  const source = {
    name: 'dangling',
    readSnapshot: async () => snapshot('dangling', { facts: [checkbox('1', { about: { namespace: 'n', id: 'GONE' } })] }),
  };
  const project = await loadProject({ root, only: [source] });
  assert.match(project.validation.errors.join('\n'), /^work\.yml:1: observation references missing declaration/);
  assert.equal(project.items[0]?.about, undefined);
});

test('one reported error does not hide the problems a source did not report', async () => {
  const facts = [{
    kind: 'declaration',
    entity: 'task',
    key: { namespace: 'n', id: 'A' },
    payload: { status: 'pending', type: 'task' },
    at,
  }, {
    kind: 'relation',
    relation: 'depends-on',
    from: { namespace: 'n', id: 'A' },
    to: { namespace: 'n', id: 'GONE' },
    at,
  }];
  const diagnostics = [{ severity: 'error', code: 'ODD', message: 'something about a cycle' }];
  const errorsOf = async (/** @type {boolean} */ validatesGraph) => {
    const source = {
      name: 'odd',
      readSnapshot: async () => snapshot('odd', { facts, diagnostics, metadata: { validatesGraph } }),
    };
    const { errors } = await lintProject({ root, only: [source] });
    return errors.length;
  };
  assert.equal(await errorsOf(false), 2);
  assert.equal(await errorsOf(true), 1);
});

test('only a warning with an effect reaches the answer', async () => {
  const warning = { severity: 'warning', code: 'ODD_SKIPPED', message: 'a row' };
  const source = {
    name: 'warns',
    readSnapshot: async () => snapshot('warns', { diagnostics: [{ ...warning, effect: 'omitted' }, warning] }),
  };
  const project = await loadProject({ root, only: [source] });
  assert.equal(project.warnings.length, 1);
  assert.equal(project.validation.warnings.length, 1);
});

test('what an extension says about itself is optional, but never misleading', async () => {
  const about = { displayName: 'Odd One', description: 'Does odd things.', url: 'https://example.com/odd' };
  const odd = returning({});
  const fine = await howProject({ root, only: [work, { ...odd, ...about }] });
  assert.deepEqual(fine.extensions.slice(1), [{ name: 'odd', provides: ['information'], ...about, guidance: undefined }]);

  for (const wrong of [
    { displayName: '' }, { displayName: 'Odd\nSource diarium (Diarium)' }, { description: ' ' },
    { url: 'javascript:alert(1)' }, { url: 'file:///etc/passwd' }, { url: 'example.com' },
  ]) {
    const { extensions: [, entry] } = await howProject({ root, only: [work, { ...odd, ...wrong }] });
    assert.match(entry?.error ?? '', /^invalid answer/, JSON.stringify(wrong));
    await assert.rejects(howProject({ root, only: [{ ...work, ...wrong }] }), { code: 'ECONFIG' });
    // It is only for show, so it takes nothing else down.
    const project = await loadProject({ root, only: [work, { ...odd, ...wrong }] });
    assert.equal(project.contributions[0]?.error, undefined);
  }
});

test('settings parsing has the same deadline as the hooks that consume it', async () => {
  for (const read of [loadProject, howProject, lintProject]) {
    /** @type {AbortSignal[]} */
    const signals = [];
    /** @type {ExtensionPlugin<unknown>} */
    const source = {
      ...work,
      parseSettings (value, { signal }) {
        signals.push(signal);
        // Resolve eventually so the regression fails even without the deadline.
        return new Promise(resolve => { setTimeout(resolve, 100, value); });
      },
    };
    await assert.rejects(read({ root, only: [[source, {}]], timeout: 20 }), {
      code: 'ECONFIG', message: /settings for the extension "work".*no answer within 20 ms/,
    });
    assert.equal(signals[0]?.aborted, true);
  }
});

test('each contributor gets a frozen copy of its own snapshot from this read', async () => {
  /**
   * @param {string} name
   * @returns {ExtensionPlugin}
   */
  const mixed = name => ({
    name,
    // Provider labels need not be unique. Records belong to the hook that read them.
    readSnapshot: async () => snapshot('shared', { facts: [], metadata: { origin: name, data: [name] } }),
    async contribute ({ snapshot: own }) {
      assert.ok(own && Object.isFrozen(own));
      assert.ok(Object.isFrozen(own.metadata?.['data']));
      assert.ok(Object.isFrozen(own.facts));
      assert.equal(own.metadata?.['origin'], name);
      return { messages: [name] };
    },
  });
  const result = await loadProject({
    root,
    only: [mixed('first'), {
      name: 'information',
      async contribute ({ snapshot: own }) {
        assert.equal(own, undefined);
        return { messages: ['none'] };
      },
    }, work, mixed('second')],
  });
  assert.deepEqual(result.contributions.map(entry => entry.messages), [['first'], ['none'], ['second']]);
  assert.deepEqual(computeReady(result).ready.map(task => task.id), ['work/A']);
});

test('snapshot metadata stays local to the read when later hooks reuse an array', async () => {
  const values = ['initial'];
  /** @type {ExtensionPlugin} */
  const mixed = {
    name: 'mixed',
    async readSnapshot () {
      return { ...snapshot('mixed'), metadata: { values } };
    },
    async contribute ({ snapshot: own }) {
      return { messages: [JSON.stringify(own?.metadata?.['values'])] };
    },
  };
  const reuse = {
    name: 'second',
    async readSnapshot () {
      values[0] = 'changed';
      return snapshot('second');
    },
  };
  const project = await loadProject({ root, only: [mixed, reuse] });
  assert.deepEqual(project.contributions[0]?.messages, ['["initial"]']);
  assert.deepEqual(project.snapshots[0]?.metadata?.['values'], ['initial']);
});

test('unprintable rejection values cannot erase other results', async () => {
  for (const reason of [
    Object.create(null),
    { toString: 'offline' },
    Object.defineProperty(new Error('offline'), 'code', { get: boom }),
    Object.defineProperty(new Error('offline'), 'cause', { get: boom }),
  ]) {
    const reject = () => Promise.reject(reason);
    /** @type {ExtensionPlugin[]} */
    const only = [work, { name: 'broken', contribute: reject, how: reject, lintTasks: reject }, returning({ messages: ['still here'] })];
    const project = await loadProject({ root, only });
    assert.deepEqual(computeReady(project).ready.map(task => task.id), ['work/A']);
    const [failed] = project.contributions;
    assert.equal(failed && 'code' in failed && failed.code, 'EEXTENSION');
    assert.ok(project.contributions[0]?.error);
    assert.deepEqual(project.contributions[1]?.messages, ['still here']);
    const lint = await lintProject({ root, only });
    const how = await howProject({ root, only });
    assert.match(lint.incomplete?.[0] ?? '', /broken: its check failed/);
    assert.equal(how.extensions[1]?.code, 'EEXTENSION');
    await assert.rejects(loadProject({ root, only: [{ name: 'source', readSnapshot: reject }] }), { code: 'EREAD' });
    await assert.rejects(loadProject({ root, only: [[{ ...work, parseSettings: reject }, {}]] }), { code: 'ECONFIG' });
  }
});
