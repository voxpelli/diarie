import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { loadProject } from 'diarie';
import { factNamespace, nativeId, parseSnapshot } from 'diarie/extensions';
import * as fc from 'fast-check';

import { worthChecking } from '../../lib/evidence.js';
import { computeReady, computeStats } from '../../lib/project-compute.js';
import { revisionNames } from '../../lib/source-links.js';
import { propertyParameters } from './helpers/fast-check.js';

/** @import { ExtensionPlugin } from 'diarie/extensions' */

const IDS = ['A', 'B', 'C', 'D'];

test('valid evidence never changes what is ready, and only ever doubts open tasks', async () => {
  const root = tmpdir();
  const status = fc.constantFrom('pending', 'in_progress', 'completed', 'failed', 'deferred', 'cancelled');
  await fc.assert(fc.asyncProperty(
    fc.tuple(status, status, status, status),
    fc.array(fc.constantFrom(...IDS), { maxLength: 8 }),
    async (statuses, claims) => {
      const work = {
        name: 'work',
        readSnapshot: async () => parseSnapshot({
          protocol: 1,
          provider: 'work',
          scope: 'work',
          facts: IDS.map((id, index) => ({
            kind: 'declaration', entity: 'task', key: { namespace: 'n', id }, payload: { status: statuses[index], type: 'task' }, at: { file: 'w' },
          })),
          diagnostics: [],
          coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
        }),
      };
      /** @type {ExtensionPlugin} */
      const witness = {
        name: 'witness',
        contribute: async () => ({
          coverage: [{ scope: 's', claim: 'c', state: 'complete' }],
          observations: claims.map((id, index) => ({
            kind: 'observation',
            role: 'evidence',
            nativeId: nativeId(String(index)),
            about: { namespace: factNamespace('n'), id },
            payload: { claim: 'completes', title: id },
            at: { revision: `abcdef${String(index).padStart(4, '0')}` },
          })),
        }),
      };
      const plain = await loadProject({ root, only: [work] });
      const project = await loadProject({ root, only: [work, witness] });
      const now = new Date(0);
      assert.equal(project.contributions[0]?.error, undefined);
      assert.deepEqual(computeReady(project), computeReady(plain));
      assert.deepEqual(computeStats(project, 1, now), computeStats(plain, 1, now));
      const open = project.tasks.filter(task => task.status !== 'completed' && task.status !== 'cancelled' && claims.some(id => task.id === `n/${id}`));
      assert.deepEqual(worthChecking(project).map(({ id }) => id), open.map(({ id }) => id));
    }
  ), propertyParameters());
});

test('every suggested revision answers exactly one distinct commit about the task', async () => {
  // Include prefixes that are all a contributor knows, and full hashes that need
  // more than the usual ten digits. The same hash can be reported in either case.
  const revision = fc.tuple(
    fc.constantFrom('abcdef0', 'ABCDEF0', '7654321'),
    fc.constantFrom('', '123', '123' + 'a'.repeat(30), '123' + 'b'.repeat(30), '0'.repeat(57))
  ).map(parts => parts.join(''));

  await fc.assert(fc.property(fc.array(revision, { minLength: 1, maxLength: 20 }), revisions => {
    const evidence = revisions.map(hash => ({ at: { revision: hash }, from: 'witness', title: 'Done' }));
    const distinct = [...new Set(revisions.map(hash => hash.toLowerCase()))];
    const names = revisionNames(evidence);
    assert.deepEqual(names, revisionNames(evidence.toReversed()));
    for (const hash of distinct) {
      const name = names.get(hash);
      if (name === undefined) assert.ok(distinct.some(other => other !== hash && other.startsWith(hash)));
      else assert.deepEqual(distinct.filter(other => other.startsWith(name)), [hash]);
    }
  }), propertyParameters());
});
