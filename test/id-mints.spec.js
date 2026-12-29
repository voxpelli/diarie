import assert from 'node:assert/strict';
import { test } from 'node:test';

import { globalIdFromKey } from '../lib/extensions-projection-ids.js';
import { globalId } from '../lib/schema-ids.js';

test('global id mint rejects malformed legacy display values', () => {
  for (const value of ['', '/id', 'namespace/']) {
    assert.throws(() => globalId(value), /namespace\/id form/);
  }
});

test('protocol global id mint rejects empty key components', () => {
  assert.throws(
    () => Reflect.apply(globalIdFromKey, undefined, [{ namespace: '', id: 'id' }]),
    /must not be empty/
  );
  assert.throws(
    () => Reflect.apply(globalIdFromKey, undefined, [{ namespace: 'namespace', id: '' }]),
    /must not be empty/
  );
});
