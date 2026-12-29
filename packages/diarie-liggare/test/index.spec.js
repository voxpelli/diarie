import assert from 'node:assert/strict';
import { test } from 'node:test';

import liggare, { readDueResult } from 'diarie-liggare';

/** @import { ContributorPlugin, SourcePlugin } from 'diarie/extensions' */

test('the package itself preserves capped-result coverage', async () => {
  const result = await readDueResult({
    async callTool () {
      return {
        structuredContent: {
          total: 1,
          returned: 1,
          truncated: false,
          capped: true,
          entries: [{
            todo_id: 1,
            file_path: 'src/example.js',
            line: 4,
            term: 'TODO',
            comment: 'Replace temporary branch',
            condition_raw: '2026-01-01',
            is_expired: 1,
            is_resolved: 0,
          }],
        },
      };
    },
  });
  assert.equal(result.coverage, 'partial');
  assert.equal(result.reminders[0]?.source.file, 'src/example.js');
});

test('the published types allow it as a source and as a contributor', () => {
  /** @type {SourcePlugin} */
  const source = liggare;
  /** @type {ContributorPlugin} */
  const contributor = liggare;
  assert.equal(source.name, contributor.name);
});
