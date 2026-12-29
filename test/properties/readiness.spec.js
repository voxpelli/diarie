import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';
import {
  computeReady, isPriority, isStatus, isTaskType, nsId,
} from 'diarie';

import { propertyParameters } from './helpers/fast-check.js';

/** @import { Task } from '../../lib/extensions/diarium/store/load-tasks.js' */

const taskIds = fc.uniqueArray(
  fc.stringMatching(/^[A-Z][A-Z0-9]{0,5}$/),
  { minLength: 1, maxLength: 8, comparator: 'SameValueZero' }
);

const taskSets = taskIds.chain(ids => fc.tuple(
  ...ids.map(id => fc.record({
    id: fc.constant(id),
    status: fc.constantFrom('pending', 'in_progress', 'completed', 'failed', 'deferred', 'cancelled'),
    type: fc.constantFrom('task', 'doc', 'decision', 'milestone'),
    deps: fc.subarray(ids, { maxLength: Math.min(3, ids.length) }),
    parent: fc.option(fc.constantFrom(...ids), { nil: undefined }),
    priority: fc.option(fc.constantFrom('critical', 'high', 'medium', 'low', 'backlog'), { nil: undefined }),
    epic: fc.boolean(),
  }))
).map(rows => rows.map(row => toTask(row, rows))));

test('globalized references are idempotent across later slugs', async () => {
  await fc.assert(fc.property(
    fc.stringMatching(/^[A-Z][A-Z0-9]{0,8}$/),
    fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/),
    fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/),
    (reference, firstSlug, secondSlug) => {
      const first = nsId(reference, firstSlug);
      assert.equal(nsId(first, secondSlug), first);
    }
  ), propertyParameters());
});

test('readiness partitions are disjoint and row-order invariant', async () => {
  await fc.assert(fc.property(
    taskSets,
    tasks => {
      const first = membership(computeReady(tasks));
      const second = membership(computeReady(tasks.toReversed()));

      assert.deepEqual(first, second);
      assert.equal(
        new Set([...first.ready, ...first.blocked, ...first.needsAttention]).size,
        first.ready.length + first.blocked.length + first.needsAttention.length
      );
    }
  ), propertyParameters());
});

/**
 * @param {Record<string, unknown>} row
 * @param {Array<Record<string, unknown>>} rows
 * @returns {Task}
 */
function toTask (row, rows) {
  const id = nsId(String(row['id']), 'generated');
  const knownIds = new Set(rows.map(candidate => candidate['id']).map(String));
  const rawDeps = Array.isArray(row['deps']) ? row['deps'] : [];
  const deps = rawDeps
    .map(String)
    .filter(value => knownIds.has(value))
    .map(value => nsId(value, 'generated'));
  const rawParent = row['parent'];
  const parent = typeof rawParent === 'string' && knownIds.has(rawParent)
    ? nsId(rawParent, 'generated')
    : undefined;
  const { priority, status, type } = row;
  if (!isStatus(status) || !isTaskType(type)) {
    throw new Error('Generated task has invalid vocabulary');
  }
  if (priority !== undefined && !isPriority(priority)) {
    throw new Error('Generated task has invalid priority');
  }

  return {
    id,
    status,
    type,
    deps,
    ...(parent === undefined ? {} : { parent }),
    ...(priority === undefined ? {} : { priority }),
    ...(row['epic'] ? { labels: ['epic'] } : {}),
  };
}

/**
 * @param {ReturnType<typeof computeReady>} result
 * @returns {{ready: string[], blocked:string[], needsAttention:string[]}}
 */
function membership (result) {
  return {
    ready: result.ready.map(task => task.id).toSorted(),
    blocked: result.blocked.map(task => task.id).toSorted(),
    needsAttention: result.needsAttention.map(task => task.id).toSorted(),
  };
}
