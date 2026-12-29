import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hasOwn } from '@voxpelli/typed-utils';
import * as fc from 'fast-check';

import { STATUS_MAP, TYPE_MAP } from '../../lib/extensions/diarium/migrate/bd-map.js';
import { projectLive } from '../../lib/extensions/diarium/migrate/bootstrap.js';
import { propertyParameters } from './helpers/fast-check.js';

/** @import { BdIssue } from '../../lib/extensions/diarium/migrate/bd-map.js' */

const generatedIssue = fc.record({
  id: fc.stringMatching(/^P-[A-Z0-9]{1,5}$/),
  dependency: fc.stringMatching(/^P-[A-Z0-9]{1,5}$/),
  status: fc.constantFrom('open', 'in_progress', 'deferred'),
  issueType: fc.constantFrom(...Object.keys(TYPE_MAP)),
  priority: fc.integer({ min: 0, max: 4 }),
  title: fc.string(),
  labels: fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
});

test('shipping migration conserves live task identity and edges', async () => {
  await fc.assert(fc.property(
    generatedIssue,
    generated => {
      const issue = /** @satisfies {BdIssue} */ ({
        id: generated.id,
        title: generated.title,
        status: generated.status,
        issue_type: generated.issueType,
        priority: generated.priority,
        labels: generated.labels,
        dependencies: [{
          depends_on_id: generated.dependency,
          type: 'blocks',
        }],
      });
      /** @type {string[]} */
      const droppedEdges = [];
      const mapped = hasOwn(TYPE_MAP, generated.issueType)
        ? TYPE_MAP[generated.issueType]
        : undefined;
      assert.ok(mapped);

      const row = projectLive(
        issue,
        new Set([generated.id, generated.dependency]),
        droppedEdges
      );

      assert.equal(row.id, generated.id);
      assert.equal(
        row.status,
        generated.status === 'deferred' ? 'deferred' : STATUS_MAP[generated.status]
      );
      assert.equal(row.type, mapped.type);
      assert.deepEqual(row.deps, [generated.dependency]);
      assert.deepEqual(droppedEdges, []);
    }
  ), propertyParameters());
});
