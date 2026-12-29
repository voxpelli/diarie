import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extendedGuardedArrayIncludes } from '../lib/utils/type-utils.js';

test('extended guarded includes supports arrays and sets', () => {
  assert.equal(extendedGuardedArrayIncludes(['a'], 'a'), true);
  assert.equal(extendedGuardedArrayIncludes(['a'], 'b'), false);
  assert.equal(extendedGuardedArrayIncludes(new Set(['a']), 'a'), true);
  assert.equal(extendedGuardedArrayIncludes(new Set(['a']), 'b'), false);
});

test('extended guarded includes rejects unsupported collections', () => {
  assert.throws(
    () => Reflect.apply(extendedGuardedArrayIncludes, undefined, [new WeakSet(), 'a']),
    /Invalid collection type/
  );
});
