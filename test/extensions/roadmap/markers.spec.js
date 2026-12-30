import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { computeStats, howProject, loadProject } from 'diarie';

import { parseRoadmap } from '../../../lib/extensions/roadmap/parse.js';

test('a leading byte order mark preserves literal markers, locations and coverage', () => {
  const markdown = '- [~] Work\r\n- [~] More work\r\n- \\[~] Escaped\r\n';
  const parsed = parseRoadmap('ROADMAP.md', '\uFEFF' + markdown, true);
  assert.deepEqual(parsed.markedItems.map(item => item.line), [1, 2]);
  assert.deepEqual(parsed, parseRoadmap('ROADMAP.md', markdown, true));
});

test('how cites the local legend and uncounted marks without assigning a graph state', async t => {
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
  assert.match(project.coverage[0]?.note ?? '', /4 × \[~\].*1 × \[ \] in tables, 1 × \[~\] in tables.*diarie how/);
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

test('GFM list markers and Diarie labels answer separate questions', async t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-marks-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = 'ROADMAP.md';
  writeFileSync(join(root, file), [
    '- [ ] Planned',
    '- [x] Shipped',
    '- [X] Complete',
    '- [\t] Tab',
    '- [~] Ship **examples**',
    '- [R] In review',
    '- [!] Urgent',
    '- [—] Later',
    '- [x]missing space',
  ].join('\n'));
  const project = await loadProject({ root });
  const counts = { total: 4, open: 2, checked: 2 };
  assert.deepEqual(computeStats(project).checklist, counts);
  assert.deepEqual(project.tasks, []);
  const example = { marker: '[~]', title: 'Ship examples', file, line: 5 };
  assert.deepEqual(project.snapshots[0]?.metadata?.['markedItems'], [
    { ...example, label: 'in progress', origin: 'default' },
  ]);
  assert.match(project.coverage[0]?.note ?? '', /1 × \[~\] “in progress” \(Diarie default/);
  const markerLabels = { '[~]': 'partial', '[R]': 'manager review', '[!]': 'important', '[—]': 'deferred' };
  writeFileSync(join(root, 'diarie.config.json'), JSON.stringify({ extensions: [['roadmap', { markerLabels }]] }));
  const configured = await loadProject({ root });
  assert.deepEqual(configured.items, project.items);
  assert.deepEqual(computeStats(configured).checklist, counts);
  assert.deepEqual(configured.tasks, []);
  assert.deepEqual(configured.snapshots[0]?.metadata?.['markedItems'], [
    { ...example, label: 'partial', origin: 'configured' },
    { file, line: 6, marker: '[R]', title: 'In review', label: 'manager review', origin: 'configured' },
    { file, line: 7, marker: '[!]', title: 'Urgent', label: 'important', origin: 'configured' },
    { file, line: 8, marker: '[—]', title: 'Later', label: 'deferred', origin: 'configured' },
  ]);
  const { extensions: [entry] } = await howProject({ root });
  assert.match(entry?.guidance?.covers.join('\n') ?? '', /1 × \[~\] “partial” \(configured\)/);
  assert.doesNotMatch(configured.coverage[0]?.note ?? '', /Diarie default/);
  const explicit = await loadProject({ root, only: [['roadmap', { markerLabels: { '[~]': 'in progress' } }]] });
  assert.match(explicit.coverage[0]?.note ?? '', /“in progress” \(configured\)/);
  const off = await loadProject({ root, only: [['roadmap', { markerLabels: { '[~]': false } }]] });
  assert.equal(off.snapshots[0]?.metadata?.['markedItems'], undefined);
  assert.match(off.coverage[0]?.note ?? '', /1 × \[~\],/);
});

test('marker labels cannot redefine GFM, hide typos or smuggle in a second line', async t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-marks-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Test');
  for (const [marker, label] of /** @type {const} */ ([
    ['[X]', 'testing'], ['[x]', false], ['[ ]', 'unknown'], ['[\t]', 'open'], ['~', 'active'],
    ['[ok]', 'complete'], ['[~]', '  '], ['[~]', 'a\nb'], ['[~]', true],
  ])) {
    await assert.rejects(loadProject({ root, only: [['roadmap', { markerLabels: { [marker]: label } }]] }), { code: 'ECONFIG' });
  }
});

test('only literal markers on list entries with titles receive a reading', () => {
  const { gaps, markedItems } = parseRoadmap('TODO.md', [
    '- `[~]` In progress',
    '- [~](example.md) Link',
    '- [~]**no space**',
    '- \\[~] Escaped',
    '- &#91;~] Entity',
    '- [~]',
    '- [ ] [~] Quoted mark',
    '',
    '> - [~] Old plan',
    '',
    '| Work |',
    '| --- |',
    '| [~] cell |',
    '',
    '1. [~] First',
    '   - [/] Test',
    '   - [✓] Check',
    '   - [🟢] Ready',
    '',
    '~~~',
    '- [~] Example',
    '~~~',
  ].join('\r\n'), true, { '[/]': 'started', '[✓]': 'verified', '[🟢]': 'available' });
  assert.deepEqual(markedItems.map(item => [item.line, item.title, item.origin]), [
    [15, 'First', 'default'], [16, 'Test', 'configured'], [17, 'Check', 'configured'], [18, 'Ready', 'configured'],
  ]);
  assert.deepEqual(gaps.filter(gap => gap.description.includes('code spans')), [
    { line: 1, description: 'list items starting with [~] in code spans' },
  ]);
});

test('plain and JSON results keep marker counts beside the checklist with or without matches', t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-marks-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Planned\n- [~] Editor\n- [~] Settings\n');
  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const run = (/** @type {string[]} */ ...args) =>
    spawnSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' });
  const result = run('stats', '--json');
  const { checklist, coverage: [coverage] } = JSON.parse(result.stdout);
  assert.deepEqual(checklist, { total: 1, open: 1, checked: 0 });
  assert.equal(coverage.state, 'complete');
  assert.equal(coverage.note, 'Outside the checkbox count — 2 × [~] “in progress” (Diarie default). Run diarie how for locations.');
  for (const args of [['stats'], ['ready', '--strict'], ['ready', '--filter', 'completed']]) {
    const { status, stderr, stdout } = run(...args);
    assert.equal(status, 0, stdout);
    assert.equal(stderr, '');
    assert.match(stdout, /\n\nOutside the checkbox count\n {2}2 × \[~\] “in progress” \(Diarie default\)\n {2}Run `diarie how` for locations\./);
    assert.equal(stdout.split('`diarie how` for locations').length, 2, stdout);
  }
  writeFileSync(join(root, 'ROADMAP.md'), '- [~] Editor\n\n[Missing](child/ROADMAP.md)\n');
  const partial = run('ready', '--strict');
  assert.equal(partial.status, 2);
  assert.match(partial.stdout, /Incomplete \(partial\)/);
  assert.match(partial.stdout, /1 × \[~\]/);
  for (const { stdout } of [partial, run('stats', '--sections'), run('ready', '--filter', 'pending')]) {
    assert.equal(stdout.match(/diarie how/g)?.length, 1, stdout);
    assert.match(stdout, /Run `diarie how` for locations\./);
  }
});
