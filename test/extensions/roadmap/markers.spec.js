import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { computeStats, howProject, loadProject } from 'diarie';

import { parseRoadmap } from '../../../lib/extensions/roadmap/parse.js';

test('how cites the local legend and uncounted marks without assigning a state', async t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-marks-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = 'ROADMAP.md';
  writeFileSync(join(root, file), [
    '# Capabilities',
    '',
    'Published on the main branch.',
    'Legend: `[x]` shipped, `[~]` still needs packaging, `[ ]` planned.',
    '',
    '- [x] Engine',
    '- [~] Examples',
    '- [~] Authentication',
    '- [~] Deployment',
    '- [~] Monitoring',
    '- [ ] Document failures',
    '',
    '| Work | Status |',
    '| --- | --- |',
    '| Guide | [ ] |',
    '| Release | [~] (version bound) |',
  ].join('\n'));
  const { extensions: [entry] } = await howProject({ root });
  const marked = entry?.guidance?.limitations.filter(gap => gap.description.includes('mark'));
  assert.deepEqual(marked, [
    { description: 'prose about the markers [x] [~] [ ]', locations: [{ file, line: 4 }] },
    {
      description: 'list items marked [~] outside the checklist',
      locations: [7, 8, 9].map(line => ({ file, line })),
      additionalLocations: 1,
    },
    { description: 'table cells marked [ ] outside the checklist', locations: [{ file, line: 15 }] },
    { description: 'table cells marked [~] outside the checklist', locations: [{ file, line: 16 }] },
  ]);
  const project = await loadProject({ root });
  assert.deepEqual(computeStats(project).checklist, { total: 2, open: 1, checked: 1 });
  assert.equal(project.coverage[0]?.state, 'complete');
  assert.match(project.coverage[0]?.claim ?? '', /Found \[~\] \[ \] outside this count.*diarie how/);
});

test('marker hints skip links, inline examples, literal tags and ordinary boxes', () => {
  const { gaps } = parseRoadmap('TODO.md', [
    '- [!] Reserved',
    '- [?] Question',
    '- [-] Skip',
    '- [?](help.md) Read this',
    '- `[~]` means something',
    '- [API] Read',
    '- [ ] First',
    '- [X] Then',
  ].join('\n'), true);
  assert.deepEqual(gaps.filter(gap => gap.description.includes('marked')).map(gap => gap.line), [1, 2, 3]);
});

test('how can direct a reader to the board when the only roadmap text is a heading', async t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-board-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '# Our [board](https://example.org/board)\n');
  const { extensions: [entry] } = await howProject({ root });
  assert.deepEqual(entry?.guidance?.limitations, [
    { description: 'links in headings of a file without checkboxes', locations: [{ file: 'ROADMAP.md', line: 1 }] },
  ]);
});
