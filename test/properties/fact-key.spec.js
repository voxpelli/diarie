import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as fc from 'fast-check';

import { factNamespace } from '../../lib/extensions-contract.js';
import { factKeyDisplay, factKeyToken, globalIdFromKey } from '../../lib/extensions-projection-ids.js';
import { propertyParameters } from './helpers/fast-check.js';

const component = fc.string({ minLength: 1 });

test('structured fact key tokens round-trip their components', async () => {
  await fc.assert(fc.property(
    component,
    component,
    (namespace, id) => {
      const key = { namespace: factNamespace(namespace), id };
      assert.deepEqual(JSON.parse(factKeyToken(key)), [namespace, id]);
      assert.equal(factKeyDisplay(key), `${namespace}/${id}`);
      assert.equal(globalIdFromKey(key), `${namespace}/${id}`);
    }
  ), propertyParameters());
});

test('distinct structured fact keys never share a canonical token', async () => {
  await fc.assert(fc.property(
    component,
    component,
    component,
    component,
    (namespaceA, idA, namespaceB, idB) => {
      const keyA = { namespace: factNamespace(namespaceA), id: idA };
      const keyB = { namespace: factNamespace(namespaceB), id: idB };
      const structurallyEqual = namespaceA === namespaceB && idA === idB;

      assert.equal(
        factKeyToken(keyA) === factKeyToken(keyB),
        structurallyEqual
      );
    }
  ), propertyParameters());
});
