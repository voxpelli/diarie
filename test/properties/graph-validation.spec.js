import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lintTaskFiles } from 'diarie';
import * as fc from 'fast-check';

import { blockingCycles } from '../../lib/blocking-cycles.js';
import { propertyParameters } from './helpers/fast-check.js';

const generatedGraphs = fc.uniqueArray(
  fc.stringMatching(/^T-[A-Z0-9]{1,4}$/),
  { minLength: 1, maxLength: 8, comparator: 'SameValueZero' }
).chain(ids => fc.tuple(
  ...ids.map(id => fc.record({
    id: fc.constant(id),
    deps: fc.subarray(ids, { maxLength: Math.min(3, ids.length) }),
  }))
));

test('lint cycle existence agrees with an independent DFS oracle', async () => {
  await fc.assert(fc.property(
    generatedGraphs,
    rows => {
      const result = lintTaskFiles([{
        name: 'generated',
        tasks: rows.map(row => ({
          ...row,
          title: row.id,
          status: 'pending',
          type: 'task',
        })),
      }]);

      assert.equal(
        result.errors.some(error => /cycle/.test(error)),
        hasCycle(rows)
      );
    }
  ), propertyParameters());
});

/**
 * @param {Array<{id:string,deps:string[]}>} rows
 * @returns {boolean}
 */
function hasCycle (rows) {
  const graph = new Map(rows.map(row => [row.id, row.deps]));
  const visiting = new Set();
  const visited = new Set();

  /**
   * @param {string} id
   * @returns {boolean}
   */
  const visit = id => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const dependency of graph.get(id) ?? []) {
      if (visit(dependency)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };

  return rows.some(row => visit(row.id));
}

test('one closed path per mutually reachable group, using only declared edges', async () => {
  await fc.assert(fc.property(generatedGraphs, rows => {
    const graph = new Map(rows.map(({ deps, id }) => [id, new Map(deps.map(dep => [dep, true]))]));
    const reachable = new Map(rows.map(({ deps, id }) => [id, new Set(deps)]));
    for (const seen of reachable.values()) {
      for (const id of seen) {
        for (const dep of graph.get(id)?.keys() ?? []) seen.add(dep);
      }
    }

    const paths = [...blockingCycles(graph)];
    for (const path of paths) {
      let cursor = path[0].from;
      for (const { from, to } of path) {
        assert.equal(from, cursor);
        assert.ok(graph.get(from)?.has(to));
        cursor = to;
      }
      assert.equal(cursor, path[0].from);
    }
    for (const [id, seen] of reachable) {
      const witnesses = paths.filter(([{ from }]) => seen.has(from) && reachable.get(from)?.has(id));
      assert.equal(witnesses.length, seen.has(id) ? 1 : 0);
    }
  }), propertyParameters());
});
