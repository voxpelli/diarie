import assert from 'node:assert/strict';
import { test } from 'node:test';

import { computeStats, lintTaskFiles } from 'diarie';
import {
  IS_RATCHETING_TYPE, isPriority, isStatus, isTaskType, PRIORITY_RANK, REQUIRED_FIELDS,
  STRING_FIELDS, VALID_ERROR_CODES, VALID_PRIORITIES, VALID_STATUSES, VALID_TYPES,
} from 'diarie/schema';

test('the exported vocabularies refuse add, delete and clear', () => {
  for (const values of [VALID_STATUSES, VALID_PRIORITIES, VALID_TYPES]) {
    const before = [...values];
    assert.throws(() => Reflect.apply(Reflect.get(values, 'add'), values, ['typo']), TypeError);
    assert.throws(() => Reflect.apply(Reflect.get(values, 'delete'), values, [before[0]]), TypeError);
    assert.throws(() => Reflect.apply(Reflect.get(values, 'clear'), values, []), TypeError);
    assert.deepEqual([...values], before);
  }
});

test('the exported schema cannot change required fields, priority order or completion checks', () => {
  assert.equal(Reflect.set(PRIORITY_RANK, 'high', 99), false);
  assert.equal(Reflect.set(IS_RATCHETING_TYPE, 'task', false), false);
  for (const values of [REQUIRED_FIELDS, STRING_FIELDS, VALID_ERROR_CODES]) {
    assert.equal(Reflect.set(values, 'length', 0), false);
  }
  const { errors } = lintTaskFiles([{ name: 'work', tasks: [{ id: 'A', type: 'task', status: 'pending' }] }]);
  assert.match(errors.join('\n'), /missing required field: title/);
});

test('statistics and predicates use the same ordered vocabulary as the public sets', () => {
  const { byPriority, byStatus, byType } = computeStats([]);
  assert.deepEqual(Object.keys(byStatus), [...VALID_STATUSES]);
  assert.deepEqual(Object.keys(byPriority), [...VALID_PRIORITIES]);
  assert.deepEqual(Object.keys(byType), [...VALID_TYPES]);
  assert.ok([...VALID_STATUSES].every(isStatus));
  assert.ok([...VALID_PRIORITIES].every(isPriority));
  assert.ok([...VALID_TYPES].every(isTaskType));
  assert.equal(isStatus('pendign'), false);
  assert.equal(isPriority('urgent'), false);
  assert.equal(isTaskType('epic'), false);
});

test('core rules are independent of the public Set views', () => {
  // A direct call to a built-in can bypass a Set subclass's overrides.
  try {
    Set.prototype.add.call(VALID_STATUSES, 'pendign');
    assert.equal(isStatus('pendign'), false);
    assert.ok(!Object.hasOwn(computeStats([]).byStatus, 'pendign'));
  } finally {
    Set.prototype.delete.call(VALID_STATUSES, 'pendign');
  }
});
