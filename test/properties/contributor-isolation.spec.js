import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import { checkExtension } from 'diarie/extensions/testing';
import * as fc from 'fast-check';

import { extensionKey } from '../../lib/extensions-packages.js';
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

test('conformance and loading agree on dependency names regardless of order or spelling', async () => {
  const root = tmpdir();
  const helper = { name: '@team', contribute: async () => ({}) };
  await fc.assert(fc.asyncProperty(
    fc.constantFrom('work', 'diarie-work'), fc.constantFrom('@team', '@team/diarie'),
    fc.constantFrom('..', './bad', 'bad/path', '@team/../bad', '', 42, false),
    fc.integer({ min: 0, max: 2 }),
    async (first, second, bad, position) => {
      const valid = { name: 'reader', dependencies: [first, second], contribute: async () => ({}) };
      assert.deepEqual(await checkExtension(valid, { root }), []);
      await loadProject({ root, only: [valid, helper, work] });
      /** @type {unknown[]} */
      const dependencies = [first, second];
      dependencies.splice(position, 0, bad);
      for (const names of [dependencies, dependencies.toReversed()]) {
        const invalid = { ...valid };
        Reflect.set(invalid, 'dependencies', names);
        const problems = await checkExtension(invalid, { root });
        assert.match(problems.join(' '), /dependencies/);
        await assert.rejects(loadProject({ root, only: [invalid, helper, work] }), { code: 'ECONFIG', message: /dependencies/ });
      }
    }
  ), propertyParameters());
});

test('changing package spelling preserves self-dependency errors and runs valid dependencies once in order', async () => {
  const root = tmpdir();
  await fc.assert(fc.asyncProperty(
    fc.stringMatching(/^[a-z][a-z0-9~-]{0,8}$/), fc.boolean(), fc.boolean(), fc.boolean(),
    async (suffix, scoped, full, reversed) => {
      const short = scoped ? `@team-${suffix}` : `addon-${suffix}`;
      const canonical = scoped ? `${short}/diarie` : `diarie-${short}`;
      assert.equal(extensionKey(short), canonical);
      assert.equal(extensionKey(canonical), canonical);
      const name = full ? canonical : short;
      const alias = full ? short : canonical;
      const helper = { name, contribute: async () => ({}) };
      const reader = { name: 'reader', dependencies: [alias], contribute: async () => ({}) };
      const dependent = { name: 'dependent', dependencies: ['diarie-reader', name], contribute: async () => ({}) };
      const order = reversed ? [helper, reader] : [reader, helper];
      assert.deepEqual(await checkExtension(reader, { root }), []);
      const project = await loadProject({ root, only: [work, dependent, ...order] });
      assert.deepEqual(project.contributions.map(entry => entry.name), [name, 'reader', 'dependent']);
      assert.deepEqual(reader.dependencies, [alias]);
      for (const dependency of [name, alias]) {
        const self = { ...helper, dependencies: reversed ? ['work', dependency] : [dependency, 'work'] };
        const issues = await checkExtension(self, { root });
        assert.match(issues.join(' '), /cannot depend on itself/);
        await assert.rejects(loadProject({ root, only: [work, self] }), { code: 'ECONFIG', message: /cannot depend on itself/ });
      }
    }
  ), propertyParameters());
});
