import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  computeReady, computeStats, lintProject, loadProject,
} from 'diarie';
import {
  assertNever, assertSnapshot, isSnapshot, parseSnapshot, PROTOCOL_VERSION,
} from 'diarie/extensions';

import { doTheWork as doReady } from '../../lib/commands/ready.js';
import { resolveProject } from '../../lib/project.js';

/** @import { ExtensionPlugin, TaskPayload } from 'diarie/extensions' */

const validSnapshotInput = {
  protocol: 1,
  provider: 'fixture',
  scope: 'fixture scope',
  facts: [
    {
      kind: 'declaration',
      entity: 'task',
      key: { namespace: 'work', id: 'T-1' },
      payload: {
        title: 'Protocol task',
        status: 'pending',
        type: 'task',
      },
      at: { file: 'fixture.yml', start: 1, end: 1, unit: 'line' },
    },
    {
      kind: 'observation',
      role: 'checklist',
      nativeId: 'fixture:9',
      about: { namespace: 'work', id: 'T-1' },
      payload: {
        title: 'Explains the task',
        checked: false,
        headings: ['Evidence'],
        links: [],
        issueRefs: [],
      },
      at: { file: 'fixture.md', start: 9, end: 9, unit: 'line' },
    },
  ],
  diagnostics: [],
  coverage: [{
    scope: 'fixture scope',
    claim: 'all fixture records',
    state: 'complete',
  }],
  metadata: { kind: 'graph', fileCount: 2 },
};
const validSnapshot = parseSnapshot(validSnapshotInput);

/**
 * @param {string} provider
 * @param {string} id
 * @param {string} dependency
 * @returns {ExtensionPlugin}
 */
function graphSource (provider, id, dependency) {
  return {
    name: provider,
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider,
        scope: provider,
        facts: [{
          kind: 'declaration',
          entity: 'task',
          key: { namespace: provider, id },
          payload: { title: id, status: 'pending', type: 'task' },
          at: { file: `${provider}.yml`, start: 1, end: 1, unit: 'line' },
        }, {
          kind: 'relation',
          relation: 'depends-on',
          from: { namespace: provider, id },
          to: { namespace: dependency === 'A' ? 'first' : 'second', id: dependency },
          at: { file: `${provider}.yml`, start: 2, end: 2, unit: 'line' },
        }],
        diagnostics: [],
        coverage: [{ scope: provider, claim: 'all provider tasks', state: 'complete' }],
      });
    },
  };
}

test('a checklist annotation is optional text, separate from the title and identity', () => {
  const [task, item] = validSnapshotInput.facts;
  assert.ok(task && item);
  const input = (/** @type {unknown} */ annotation) => ({
    ...validSnapshotInput,
    facts: [task, { ...item, payload: { ...item.payload, annotation } }],
  });
  const parsed = parseSnapshot(input('Requires macOS')).facts[1];
  assert.ok(parsed?.kind === 'observation');
  assert.equal(parsed.payload.annotation, 'Requires macOS');
  assert.equal(parsed.payload.title, 'Explains the task');
  assert.equal(parsed.nativeId, item.nativeId);
  for (const invalid of ['', 9, {}]) assert.equal(isSnapshot(input(invalid)), false);
});

test('the protocol subpath validates and preserves discriminated snapshots', () => {
  assert.equal(PROTOCOL_VERSION, 1);
  assert.doesNotThrow(() => assertSnapshot(validSnapshotInput));
  assert.equal(isSnapshot(validSnapshot), true);
  assert.deepEqual(parseSnapshot(validSnapshot), validSnapshot);
  assert.equal(isSnapshot({ ...validSnapshotInput, protocol: 2 }), false);
  assert.throws(() => parseSnapshot({
    ...validSnapshotInput,
    unknownFutureField: true,
  }), /unrecognized/i);
  assert.throws(() => parseSnapshot({
    ...validSnapshotInput,
    coverage: [{ scope: 'fixture', claim: 'scan', state: 'partial' }],
  }), /reason/i);
  assert.throws(() => assertSnapshot({
    ...validSnapshotInput,
    provider: '',
  }), /provider/i);
  assert.throws(() => Reflect.apply(assertNever, undefined, [{ kind: 'future' }]), /Unhandled discriminant/);
});

test('a coverage note explains a count without replacing the reason for an incomplete read', () => {
  const part = { scope: 'fixtures', claim: 'only top-level entries', note: 'One archived entry' };
  const coverage = [
    { ...part, state: 'complete' },
    { ...part, state: 'partial', reason: 'One file missing' },
    { ...part, state: 'unknown', reason: 'No total available' },
  ];
  assert.deepEqual(parseSnapshot({ ...validSnapshotInput, coverage }).coverage, coverage);
  for (const invalid of [{ state: 'complete', note: 12 }, { state: 'complete', note: '' }, { state: 'partial' }, { state: 'unknown' }]) {
    assert.equal(isSnapshot({ ...validSnapshotInput, coverage: [{ ...part, ...invalid }] }), false);
  }
});

test('provider metadata is copied as JSON data', () => {
  const values = ['a'];
  const snapshot = parseSnapshot({ ...validSnapshotInput, metadata: { details: { values } } });
  values.push('b');
  assert.deepEqual(snapshot.metadata, { details: { values: ['a'] } });
  for (const invalid of [() => {}, new Map(), 1n]) {
    assert.equal(isSnapshot({ ...validSnapshotInput, metadata: { details: invalid } }), false);
  }
});

test('a provider can require qualified references without changing task identity', () => {
  for (const entity of ['task', 'epic']) {
    const declaration = { ...validSnapshotInput.facts[0], entity, qualifiedOnly: true };
    const input = { ...validSnapshotInput, facts: [declaration] };
    assert.deepEqual(parseSnapshot(input).facts, [declaration]);
    assert.throws(() => parseSnapshot({
      ...input,
      facts: [{ ...declaration, qualifiedOnly: 'false' }],
    }), /qualifiedOnly/);
  }
});

test('every public task payload field round-trips and a URL belongs to the location', () => {
  // A new projected Task field must either be in the protocol or stay out of TaskPayload.
  /** @type {Required<TaskPayload>} */
  const payload = {
    title: 'Review the draft',
    status: 'pending',
    priority: 'medium',
    type: 'task',
    labels: ['review'],
    acceptance_criteria: ['Signed off'],
    description: 'Read the draft and sign off.',
    agent: 'reader',
    updated: '2026-03-04',
    answered: ['123abcd waiting for review'],
    reopened: '2026-03-05',
  };
  const at = { url: 'https://example.com/issues/1' };
  const declaration = { ...validSnapshotInput.facts[0], payload, at };
  const input = { ...validSnapshotInput, facts: [declaration] };
  assert.deepEqual(parseSnapshot(input).facts, [declaration]);
  assert.throws(() => parseSnapshot({
    ...input,
    facts: [{ ...declaration, payload: { ...payload, url: at.url } }],
  }), /unrecognized.*url/i);
});

test('trusted source objects project declarations and observations without using repository imports', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-object-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = /** @satisfies {ExtensionPlugin} */ ({
    name: 'fixture',
    async readSnapshot () {
      return validSnapshot;
    },
  });
  const project = await loadProject({ root, only: [source] });
  assert.equal(project.extensions[0], 'fixture');
  assert.equal(project.tasks[0]?.id, 'work/T-1');
  assert.equal(project.items[0]?.about, 'work/T-1');
  assert.deepEqual(project.coverage, validSnapshot.coverage);
  assert.deepEqual(project.snapshots, [validSnapshot]);
  assert.deepEqual(await lintProject({ root, only: [source] }), {
    errors: [],
    warnings: [],
    notices: [],
    fileCount: 2,
  });
});

test('partial coverage affects strict reads', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-hint-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'hinted',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'hinted',
        scope: root,
        facts: [],
        diagnostics: [],
        coverage: [{
          scope: root,
          claim: 'all records',
          state: 'partial',
          reason: 'the fixture posting was capped',
        }],
        metadata: { kind: 'checklist', fileCount: 1 },
      });
    },
  };
  const project = await loadProject({ root, only: [source] });
  assert.equal(project.root, root);
  const work = await doReady({ filter: undefined, project: await resolveProject({ root, only: [source] }) });
  assert.equal(work.unsound, true);
});

test('structured keys preserve slash-containing display components', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-key-components-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'slash-components',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'slash-components',
        scope: root,
        facts: [{
          kind: 'declaration',
          entity: 'task',
          key: { namespace: '/team/project', id: 'issues/T-1' },
          payload: { status: 'pending', type: 'task' },
          at: { file: 'issues.yml', start: 1, end: 1, unit: 'line' },
        }, {
          kind: 'observation',
          role: 'checklist',
          nativeId: 'observation:1',
          about: { namespace: '/team/project', id: 'issues/T-1' },
          payload: {
            title: 'Slash-containing key',
            checked: false,
            headings: [],
            links: [],
            issueRefs: [],
          },
          at: { file: 'issues.md', start: 1, end: 1, unit: 'line' },
        }],
        diagnostics: [],
        coverage: [{ scope: root, claim: 'all records', state: 'complete' }],
      });
    },
  };

  const project = await loadProject({ root, only: [source] });
  assert.equal(project.tasks[0]?.id, '/team/project/issues/T-1');
  assert.equal(project.items[0]?.about, '/team/project/issues/T-1');
  assert.deepEqual(project.validation.errors, []);
});

test('display collisions between distinct structured keys are reported as ambiguous', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-key-collision-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'collision',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'collision',
        scope: root,
        facts: [
          {
            kind: 'declaration',
            entity: 'task',
            key: { namespace: 'a/b', id: 'c' },
            payload: { status: 'pending', type: 'task' },
            at: { file: 'first.yml', start: 1, end: 1, unit: 'line' },
          },
          {
            kind: 'declaration',
            entity: 'task',
            key: { namespace: 'a', id: 'b/c' },
            payload: { status: 'pending', type: 'task' },
            at: { file: 'second.yml', start: 1, end: 1, unit: 'line' },
          },
        ],
        diagnostics: [],
        coverage: [{ scope: root, claim: 'all records', state: 'complete' }],
      });
    },
  };

  const project = await loadProject({ root, only: [source] });
  // Both rows stay, so that core withholds them as duplicates rather than losing them.
  assert.equal(project.tasks.length, 2);
  assert.deepEqual(computeReady(project).needsAttention.map(task => task.reason), ['duplicate id', 'duplicate id']);
  assert.equal(project.validation.errors.length, 1);
  assert.match(project.validation.errors[0] ?? '', /display id "a\/b\/c" is ambiguous/);
  assert.match(project.validation.errors[0] ?? '', /"namespace":"a\/b","id":"c"/);
  assert.match(project.validation.errors[0] ?? '', /"namespace":"a","id":"b\/c"/);
});

test('structured keys resolve dependencies without conflating component boundaries', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-key-relations-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'key-relations',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'key-relations',
        scope: root,
        facts: [{
          kind: 'declaration',
          entity: 'task',
          key: { namespace: 'a/b', id: 'c' },
          payload: { status: 'completed', type: 'task' },
          at: { file: 'relations.yml', start: 1, end: 1, unit: 'line' },
        }, {
          kind: 'declaration',
          entity: 'task',
          key: { namespace: 'a', id: 'b/d' },
          payload: { status: 'pending', type: 'task' },
          at: { file: 'relations.yml', start: 2, end: 2, unit: 'line' },
        }, {
          kind: 'relation',
          relation: 'depends-on',
          from: { namespace: 'a', id: 'b/d' },
          to: { namespace: 'a/b', id: 'c' },
          at: { file: 'relations.yml', start: 3, end: 3, unit: 'line' },
        }],
        diagnostics: [],
        coverage: [{ scope: root, claim: 'all records', state: 'complete' }],
      });
    },
  };

  const project = await loadProject({ root, only: [source] });
  assert.equal(project.validation.errors.length, 0);
  assert.deepEqual(project.tasks.find(task => task.id === 'a/b/d')?.deps, ['a/b/c']);
});

test('relations do not resolve a missing structured key by display collision', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-key-missing-relation-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'missing-key-relation',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'missing-key-relation',
        scope: root,
        facts: [{
          kind: 'declaration',
          entity: 'task',
          key: { namespace: 'a/b', id: 'c' },
          payload: { status: 'completed', type: 'task' },
          at: { file: 'relations.yml', start: 1, end: 1, unit: 'line' },
        }, {
          kind: 'declaration',
          entity: 'task',
          key: { namespace: 'worker', id: 'T-1' },
          payload: { status: 'pending', type: 'task' },
          at: { file: 'relations.yml', start: 2, end: 2, unit: 'line' },
        }, {
          kind: 'relation',
          relation: 'depends-on',
          from: { namespace: 'worker', id: 'T-1' },
          to: { namespace: 'a', id: 'b/c' },
          at: { file: 'relations.yml', start: 3, end: 3, unit: 'line' },
        }],
        diagnostics: [],
        coverage: [{ scope: root, claim: 'all records', state: 'complete' }],
      });
    },
  };

  const project = await loadProject({ root, only: [source] });
  assert.equal(project.validation.errors.length, 1);
  assert.match(project.validation.errors[0] ?? '', /refers to a different structured key/);
  assert.deepEqual(project.tasks.find(task => task.id === 'worker/T-1')?.deps, ['"a"/"b/c"'], 'an id that no task has');
  assert.deepEqual(computeReady(project).ready, []);
});

test('observations do not resolve a different structured key by display collision', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-key-observation-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'observation-key',
    async readSnapshot () {
      return parseSnapshot({
        protocol: 1,
        provider: 'observation-key',
        scope: root,
        facts: [{
          kind: 'declaration',
          entity: 'task',
          key: { namespace: 'a/b', id: 'c' },
          payload: { status: 'pending', type: 'task' },
          at: { file: 'observation.yml', start: 1, end: 1, unit: 'line' },
        }, {
          kind: 'observation',
          role: 'checklist',
          nativeId: 'checklist:1',
          about: { namespace: 'a', id: 'b/c' },
          payload: {
            title: 'Wrong structured identity',
            checked: false,
            headings: [],
            links: [],
            issueRefs: [],
          },
          at: { file: 'observation.md', start: 1, end: 1, unit: 'line' },
        }],
        diagnostics: [],
        coverage: [{ scope: root, claim: 'all records', state: 'complete' }],
      });
    },
  };

  const project = await loadProject({ root, only: [source] });
  assert.equal(project.items.length, 1);
  assert.equal(project.items[0]?.about, undefined);
  assert.equal(project.validation.errors.length, 1);
  assert.match(project.validation.errors[0] ?? '', /refers to a different structured key/);
});

test('invalid trusted source snapshots fail as configuration errors before composition', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-invalid-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  await assert.rejects(loadProject({
    root,
    only: [{
      name: 'broken',
      async readSnapshot () {
        return JSON.parse(`{
          "protocol": 1,
          "provider": "broken",
          "scope": ${JSON.stringify(root)},
          "facts": [{ "kind": "unknown" }],
          "diagnostics": [],
          "coverage": []
        }`);
      },
    }],
  }), { code: 'ECONFIG' });
});

test('graph-capable sources compose relations and detect cross-provider cycles', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-graph-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const project = await loadProject({
    root,
    only: [graphSource('first', 'A', 'B'), graphSource('second', 'B', 'A')],
  });
  assert.equal(project.tasks.length, 2);
  assert.deepEqual(project.tasks[0]?.deps, ['second/B']);
  assert.match(project.validation.errors.join('\n'), /combined graph cycle/);
});

test('source excerpts belong to diagnostics and survive both validation hooks', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-excerpts-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const at = { file: 'input.csv', line: 2, column: 3, text: '😃?' };
  const make = (/** @type {unknown} */ location) => ({
    ...validSnapshotInput,
    scope: root,
    diagnostics: [{ severity: 'error', code: 'BAD_CELL', message: 'Unexpected value', at: location }],
  });
  const snapshot = parseSnapshot(make(at));
  const other = { file: 'notes.txt', line: 9, column: 1, text: 'typo' };
  const extension = /** @satisfies {ExtensionPlugin} */ ({
    name: 'fixture',
    async readSnapshot () { return snapshot; },
    lintTasks () { return { errors: ['Check notes'], warnings: [], notices: [], fileCount: 1, excerpts: [other] }; },
  });
  const options = { root, only: [extension] };
  const project = await loadProject(options);
  assert.deepEqual(project.diagnostics[0]?.at, at);
  assert.deepEqual(project.validation.excerpts, [at]);
  const check = await lintProject(options);
  assert.deepEqual(check.excerpts, [at, other]);
  assert.deepEqual(check.errors, ['input.csv:2:3: Unexpected value', 'Check notes']);

  for (const bad of [{ line: 0 }, { column: 0 }, { column: 5 }, { startColumn: 4 }, { startColumn: 0 }, { text: 'x\ny' }, { text: 'x\ry' }]) {
    assert.equal(isSnapshot(make({ ...at, ...bad })), false);
  }
  assert.ok(isSnapshot(make({ ...at, column: 4 })), 'the first missing character may be at the end of the line');
});

test('validation-only advice keeps its excerpt out of the readiness answer', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-excerpts-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const at = { file: 'plan.csv', line: 2, column: 1, text: 'optional' };
  const extension = /** @satisfies {ExtensionPlugin} */ ({
    name: 'fixture',
    async readSnapshot () {
      return parseSnapshot({
        ...validSnapshotInput,
        diagnostics: [{ severity: 'warning', code: 'STYLE', message: 'Check the spelling', at }],
      });
    },
  });
  const options = { root, only: [extension] };
  const report = await lintProject(options);
  assert.deepEqual(report.excerpts, [at]);
  const result = await doReady({ project: await resolveProject(options), filter: undefined });
  assert.equal(result.mode, 'partition');
  assert.equal(result.excerpts, undefined);
  assert.equal(result.unsound, false);
});

test('contributors can compute on their inputs, and neither types nor runtime allow changing them', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-frozen-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const extension = /** @satisfies {ExtensionPlugin} */ ({
    name: 'review',
    async readSnapshot () { return validSnapshot; },
    async contribute ({ facts, items, snapshot, tasks }) {
      const [first] = computeReady(tasks).ready;
      const [item] = items;
      const [fact] = facts;
      assert.ok(first && item && fact && snapshot);
      assert.throws(() => {
        // @ts-expect-error The ready row shares the contributor's frozen dependencies.
        first.deps.push(first.id);
      }, TypeError);
      assert.throws(() => {
        // @ts-expect-error Checklist titles are source data.
        item.title = 'Replaced';
      }, TypeError);
      assert.throws(() => {
        // @ts-expect-error A contributor cannot move the source of a fact.
        fact.at = { file: 'elsewhere' };
      }, TypeError);
      assert.throws(() => {
        // @ts-expect-error Even the extension's own snapshot is frozen.
        snapshot.facts.pop();
      }, TypeError);
      return { messages: [`${first.id} of ${computeStats(tasks).total}`] };
    },
  });
  const result = await loadProject({ root, only: [extension] });
  assert.deepEqual(result.contributions[0]?.messages, ['work/T-1 of 1']);
});

test('lint hooks share one frozen read and see only their own snapshot', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-lint-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  let reads = 0;
  let checks = 0;
  const clean = { errors: [], warnings: [], notices: [], fileCount: 0 };
  const rule = /** @satisfies {ExtensionPlugin} */ ({
    name: 'review',
    lintTasks ({ facts, items, snapshot, tasks }) {
      checks++;
      assert.equal(snapshot, undefined);
      assert.equal(facts.length, 2);
      assert.equal(computeStats(tasks).total, 1);
      const [item] = items;
      assert.ok(item);
      assert.throws(() => {
        // @ts-expect-error A rule cannot edit other sources.
        item.links.push('other');
      }, TypeError);
      return { ...clean, notices: [item.title] };
    },
  });
  const reader = /** @satisfies {ExtensionPlugin} */ ({
    name: 'fixture',
    async readSnapshot () { throw new Error('use the validation snapshot'); },
    async lintSnapshot () {
      reads++;
      return parseSnapshot({ ...validSnapshotInput, metadata: { fileCount: 2, review: 'local' } });
    },
    lintTasks ({ facts, items, snapshot }) {
      checks++;
      assert.ok(snapshot);
      assert.equal(snapshot.metadata?.['review'], 'local');
      assert.equal(snapshot.facts[0], facts[0]);
      assert.ok(Object.isFrozen(snapshot.metadata));
      assert.deepEqual(items[0]?.links, []);
      return clean;
    },
  });
  // A rule registered first still sees data from sources registered later.
  const result = await lintProject({ root, only: [rule, reader] });
  assert.deepEqual(result, { ...clean, notices: ['Explains the task'], fileCount: 2 });
  assert.equal(reads, 1);
  assert.equal(checks, 2);
  await assert.rejects(lintProject({ root, only: [rule] }), { code: 'EUSAGE' });
});

test('a misspelled validation hook cannot register as an extension that does nothing', async () => {
  const misspelled = { name: 'review', lintTask () { throw new Error('never reached'); } };
  // @ts-expect-error A JavaScript caller can still omit every recognised hook.
  await assert.rejects(lintProject({ root: import.meta.dirname, only: [misspelled] }), {
    code: 'ECONFIG', message: /lintTasks/,
  });
});

test('a contributor cannot silently skip a validation snapshot', async () => {
  const misplaced = {
    name: 'review',
    async contribute () { return {}; },
    async lintSnapshot () { throw new Error('never reached'); },
  };
  // @ts-expect-error Only a reader has a validation snapshot.
  await assert.rejects(lintProject({ root: import.meta.dirname, extensions: [misplaced] }), {
    code: 'ECONFIG', message: /lintSnapshot.*readSnapshot.*lintTasks/,
  });
});
