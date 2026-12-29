import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import { computeStats, loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import * as fc from 'fast-check';

import { propertyParameters } from './helpers/fast-check.js';

test('section counts partition every observation and point to the first open one when present', async () => {
  const item = fc.record({
    file: fc.constantFrom('a.md', 'b.md'),
    headings: fc.array(fc.constantFrom('A', 'B', 'A / B', '__proto__'), { maxLength: 2 }),
    checked: fc.boolean(),
  });
  await fc.assert(fc.asyncProperty(fc.array(item, { maxLength: 40 }), async rows => {
    const source = {
      name: 'work',
      readSnapshot: async () => parseSnapshot({
        protocol: 1,
        provider: 'work',
        scope: 'work',
        metadata: { kind: 'checklist' },
        facts: rows.map(({ checked, file, headings }, index) => ({
          kind: 'observation',
          role: 'checklist',
          nativeId: String(index),
          payload: { title: 'Same title', checked, headings, links: [], issueRefs: [] },
          at: { file, unit: 'line', start: index + 1, end: index + 1 },
        })),
        diagnostics: [],
        coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
      }),
    };
    const project = await loadProject({ root: tmpdir(), only: [source] });
    const { sections } = computeStats(project);
    assert.ok(sections);
    const remaining = new Set(project.items);
    for (const { checked, headings, open, source: location } of sections) {
      const group = [...remaining].filter(entry => entry.source.file === location.file &&
        entry.headings.length === headings.length && entry.headings.every((part, index) => headings[index] === part));
      const unchecked = group.filter(entry => !entry.checked);
      assert.deepEqual(location, (unchecked[0] ?? group[0])?.source);
      assert.equal(open, unchecked.length);
      assert.equal(checked, group.length - unchecked.length);
      for (const entry of group) remaining.delete(entry);
    }
    assert.equal(remaining.size, 0);
  }), propertyParameters());
});
