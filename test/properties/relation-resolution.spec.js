import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import * as fc from 'fast-check';

import { computeReady } from '../../lib/project-compute.js';
import { propertyParameters } from './helpers/fast-check.js';

/** @typedef {{namespace:string,id:string}} Key */
/** @typedef {{key:Key,status:string}} Row */
/** @typedef {{relation:string,from:Key,to:Key}} Edge */

/** The first two have one display ID. The third is what the second is called when it is not declared. */
const key = fc.constantFrom(
  { namespace: 'a', id: 'b/c' }, { namespace: 'a/b', id: 'c' }, { namespace: '"a/b"', id: '"c"' }, { namespace: 'x', id: 'T' }, { namespace: 'x', id: 'U' }
);
const row = fc.record({ key, status: fc.constantFrom('pending', 'completed') });
const edge = fc.record({ relation: fc.constantFrom('depends-on', 'contains'), from: key, to: key });

/**
 * @param {Row[]} rows
 * @param {Edge[]} edges
 * @returns {Promise<{errors:string[],ready:string[]}>}
 */
async function project (rows, edges) {
  const at = { file: 'w' };
  const source = {
    name: 'work',
    readSnapshot: async () => parseSnapshot({
      protocol: 1,
      provider: 'work',
      scope: 'work',
      facts: [
        ...rows.map(({ key, status }) => ({ kind: 'declaration', entity: 'task', key, payload: { status, type: 'task' }, at })),
        ...edges.map(({ from, relation, to }) => ({ kind: 'relation', relation, from, to, at })),
      ],
      diagnostics: [],
      coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
    }),
  };
  const loaded = await loadProject({ root: tmpdir(), only: [source] });
  return { errors: loaded.validation.errors, ready: computeReady(loaded).ready.map(task => String(task.id)) };
}

/**
 * @param {Key} one
 * @param {Key} other
 * @returns {boolean}
 */
function same (one, other) {
  return one.namespace === other.namespace && one.id === other.id;
}

test('a task that is related to what is not declared exactly once is never ready', async () => {
  await fc.assert(fc.asyncProperty(fc.array(row, { maxLength: 5 }), fc.array(edge, { minLength: 1, maxLength: 4 }), async (rows, edges) => {
    const { errors, ready } = await project(rows, edges);
    const unclear = (/** @type {Key} */ wanted) => rows.filter(({ key }) => same(key, wanted)).length !== 1;
    for (const { from, relation, to } of edges) {
      const held = [...(unclear(to) ? [from] : []), ...(relation === 'contains' && unclear(from) ? [to] : [])];
      for (const { id, namespace } of held) {
        if (!rows.some(({ key }) => same(key, { id, namespace }))) continue;
        // Another task can have the same display ID, but then both are reported and neither is ready.
        assert.ok(!ready.includes(`${namespace}/${id}`), JSON.stringify({ id, namespace, ready }));
        assert.notEqual(errors.length, 0);
      }
    }
  }), propertyParameters());
});

test('one more relation never makes a task ready', async () => {
  await fc.assert(fc.asyncProperty(fc.array(row, { maxLength: 5 }), fc.array(edge, { maxLength: 4 }), edge, async (rows, edges, extra) => {
    const before = await project(rows, edges);
    const after = await project(rows, [...edges, extra]);
    assert.deepEqual(after.ready.filter(id => !before.ready.includes(id)), []);
  }), propertyParameters());
});

test('source order preserves containment and explicit blockers for every child type', async () => {
  await fc.assert(fc.asyncProperty(
    fc.constantFrom('task', 'doc', 'decision', 'milestone'),
    fc.constantFrom('pending', 'in_progress', 'completed', 'deferred'),
    fc.subarray(['A', 'B', 'C']),
    fc.shuffledSubarray(['A', 'B', 'C'], { minLength: 3 }),
    async (type, status, explicit, order) => {
      const at = { file: 'plan' };
      const to = { namespace: 'n', id: 'child' };
      /**
       * @param {string[]} ids
       * @returns {Promise<{ready:string[],blocked:object,attention:object}>}
       */
      async function read (ids) {
        const only = ids.map(id => {
          const from = { namespace: 'n', id };
          const name = id.toLowerCase();
          return {
            name,
            readSnapshot: async () => parseSnapshot({
              protocol: 1,
              provider: name,
              scope: name,
              diagnostics: [],
              coverage: [{ scope: name, claim: 'all', state: 'complete' }],
              facts: [
                { kind: 'declaration', entity: 'task', key: from, payload: { type: 'task', status: 'pending' }, at },
                ...(id === 'A' ? [{ kind: 'declaration', entity: 'task', key: to, payload: { type, status }, at }] : []),
                { kind: 'relation', relation: 'contains', from, to, at },
                ...(explicit.includes(id) ? [{ kind: 'relation', relation: 'depends-on', from, to, at }] : []),
              ],
            }),
          };
        });
        const project = await loadProject({ root: tmpdir(), only });
        assert.match(project.validation.errors.join(' '), /conflicting parents/);
        const { blocked, needsAttention, ready } = computeReady(project);
        return {
          ready: ready.map(task => task.id).toSorted(),
          blocked: Object.fromEntries(blocked.map(task => [task.id, [task.blockers, task.children]])),
          attention: Object.fromEntries(needsAttention.map(task => [task.id, task.reason])),
        };
      }
      const result = await read(order);
      assert.deepEqual(result, await read(order.toReversed()));
      const expected = order.filter(id => status === 'completed' || (type !== 'task' && !explicit.includes(id)));
      assert.deepEqual(result.ready.filter(id => id !== 'n/child'), expected.map(id => 'n/' + id).toSorted());
    }
  ), propertyParameters());
});
