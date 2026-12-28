import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { lintProject, loadProject } from 'diarie';
import {
  isSnapshot, parseSnapshot, PROTOCOL_VERSION,
} from 'diarie/extensions';

import { doTheWork as doReady } from '../../lib/commands/ready.js';

/** @import { SourcePlugin } from 'diarie/extensions' */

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
 * @returns {SourcePlugin}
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

test('the protocol subpath validates and preserves discriminated snapshots', () => {
  assert.equal(PROTOCOL_VERSION, 1);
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
});

test('trusted source objects project declarations and observations without using repository imports', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-object-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = /** @satisfies {SourcePlugin} */ ({
    name: 'fixture',
    async readSnapshot () {
      return validSnapshot;
    },
  });
  const project = await loadProject({ root, sources: [source], extensions: [] });
  assert.equal(project.sources[0], 'fixture');
  assert.equal(project.tasks[0]?.id, 'work/T-1');
  assert.equal(project.items[0]?.about, 'work/T-1');
  assert.deepEqual(project.coverage, validSnapshot.coverage);
  assert.deepEqual(project.snapshots, [validSnapshot]);
  assert.deepEqual(await lintProject({ root, sources: [source], extensions: [] }), {
    errors: [],
    warnings: [],
    notices: [],
    fileCount: 2,
  });
});

test('trusted source root hints and partial coverage affect strict reads', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-hint-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const source = {
    name: 'hinted',
    rootHint: () => root,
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
  const project = await loadProject({ sources: [source], extensions: [] });
  assert.equal(project.root, root);
  const work = await doReady({ root, sources: [source], extensions: [], filter: undefined });
  assert.equal(work.unsound, true);
});

test('invalid trusted source snapshots fail as configuration errors before composition', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-invalid-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  await assert.rejects(loadProject({
    root,
    sources: [{
      name: 'broken',
      async readSnapshot () {
        return /** @type {never} */ ({
          protocol: 1,
          provider: 'broken',
          scope: root,
          facts: [{ kind: 'unknown' }],
          diagnostics: [],
          coverage: [],
        });
      },
    }],
    extensions: [],
  }), { code: 'ECONFIG' });
});

test('graph-capable sources compose relations and detect cross-provider cycles', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-source-graph-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const project = await loadProject({
    root,
    sources: [graphSource('first', 'A', 'B'), graphSource('second', 'B', 'A')],
    extensions: [],
  });
  assert.equal(project.tasks.length, 2);
  assert.deepEqual(project.tasks[0]?.deps, ['second/B']);
  assert.match(project.validation.errors.join('\n'), /combined graph cycle/);
});
