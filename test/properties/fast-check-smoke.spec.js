import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';

import { propertyParameters } from './helpers/fast-check.js';

test('fast-check v5 runs async properties under node:test', async () => {
  await fc.assert(fc.property(
    fc.array(fc.integer()),
    values => {
      assert.deepEqual(values.toReversed().toReversed(), values);
    }
  ), propertyParameters());
});
