import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { loadProject } from 'diarie';
import { factNamespace, nativeId, parseSnapshot } from 'diarie/extensions';
import * as fc from 'fast-check';

import { worthChecking } from '../../lib/evidence.js';
import { computeReady, computeStats } from '../../lib/project-compute.js';
import { propertyParameters } from './helpers/fast-check.js';

/** @import { ContributorPlugin } from 'diarie/extensions' */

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
      /** @type {ContributorPlugin} */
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
      const plain = await loadProject({ root, sources: [work], extensions: [] });
      const project = await loadProject({ root, sources: [work], extensions: [witness] });
      const now = new Date(0);
      assert.equal(project.contributions[0]?.error, undefined);
      assert.deepEqual(computeReady(project), computeReady(plain));
      assert.deepEqual(computeStats(project, 1, now), computeStats(plain, 1, now));
      const open = project.tasks.filter(task => task.status !== 'completed' && task.status !== 'cancelled' && claims.some(id => task.id === `n/${id}`));
      assert.deepEqual(worthChecking(project).map(({ id }) => id), open.map(({ id }) => id));
    }
  ), propertyParameters());
});
