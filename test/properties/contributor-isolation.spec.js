import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import * as fc from 'fast-check';

import { computeReady } from '../../lib/project-compute.js';
import { propertyParameters } from './helpers/fast-check.js';

const work = {
  name: 'work',
  readSnapshot: async () => parseSnapshot({
    protocol: 1,
    provider: 'work',
    scope: 'work',
    facts: ['A', 'B'].map(id => ({
      kind: 'declaration',
      entity: 'task',
      key: { namespace: 'work', id },
      payload: { title: id, status: 'pending', type: 'task' },
      at: { file: 'work.yml', start: 1, end: 1, unit: 'line' },
    })),
    diagnostics: [],
    coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
  }),
};

test('whatever a contributor answers, the same work is ready', async () => {
  const root = tmpdir();
  const expected = computeReady(await loadProject({ root, only: [work] }));
  await fc.assert(fc.asyncProperty(
    fc.oneof(
      fc.anything(),
      fc.record({
        reminders: fc.anything(), coverage: fc.anything(), messages: fc.anything(), observations: fc.anything(), error: fc.anything(),
      }, { requiredKeys: [] })
    ),
    async output => {
      const extension = { name: 'any', contribute: async () => ({}) };
      Reflect.set(extension, 'contribute', async () => output);
      const project = await loadProject({ root, only: [work, extension] });
      assert.deepEqual(computeReady(project), expected);
      assert.equal(project.contributions[0]?.name, 'any');
    }
  ), propertyParameters());
});

test('a rejected contribution preserves readiness even for non-Error values', async () => {
  const root = tmpdir();
  const expected = computeReady(await loadProject({ root, only: [work] }));
  await fc.assert(fc.asyncProperty(
    fc.anything({ withNullPrototype: true }),
    async rejection => {
      const extension = { name: 'broken', contribute: () => Promise.reject(rejection) };
      const project = await loadProject({ root, only: [work, extension] });
      assert.deepEqual(computeReady(project), expected);
      assert.equal(typeof project.contributions[0]?.error, 'string');
    }
  ), propertyParameters());
});
