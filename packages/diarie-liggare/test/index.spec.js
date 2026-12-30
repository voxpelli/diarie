import assert from 'node:assert/strict';
import { test } from 'node:test';

import liggare, { readEntries } from 'diarie-liggare';

/** @import { ExtensionPlugin } from 'diarie/extensions' */

test('the package itself preserves capped-result coverage', async () => {
  const result = await readEntries({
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
            sub_tags: '{}',
            is_expired: 1,
            is_resolved: 0,
          }],
        },
      };
    },
  });
  assert.equal(result.coverage, 'partial');
  assert.equal(result.entries[0]?.source.file, 'src/example.js');
});

test('the published types say that it has both tasks and information', () => {
  /** @type {ExtensionPlugin} */
  const extension = liggare;
  assert.equal(extension.readSnapshot, liggare.readSnapshot);
  assert.equal(extension.contribute, liggare.contribute);
});
