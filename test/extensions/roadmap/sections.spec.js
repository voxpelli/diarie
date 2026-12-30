import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { computeStats, howProject, loadProject } from 'diarie';

/** @import { SpawnSyncReturns } from 'node:child_process' */
/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));

/**
 * @param {TestContext} t
 * @param {string[]} lines
 * @returns {string}
 */
function setup (t, lines) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-sections-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), lines.join('\n') + '\n');
  return root;
}

/**
 * @param {string} root
 * @param {string[]} flags
 * @returns {SpawnSyncReturns<string>}
 */
function stats (root, ...flags) {
  return spawnSync(process.execPath, [cli, 'stats', '--root', root, ...flags], { encoding: 'utf8' });
}

test('section counts use exact heading paths per file and point to the first open item', async t => {
  const root = setup(t, [
    '- [x] Intro', '# A', '## B', '- [x] One', '- [ ] Two', '# A / B', '- [ ] Three',
    '# A', '## B', '- [ ] Four', '', '[Package](pkg/ROADMAP.md)',
  ]);
  mkdirSync(join(root, 'pkg'));
  const child = join('pkg', 'ROADMAP.md');
  writeFileSync(join(root, child), '# A\n## B\n- [x] Five\n\n[Back](../ROADMAP.md)\n');
  const project = await loadProject({ root });
  const { sections } = computeStats(project);
  const file = 'ROADMAP.md';
  assert.deepEqual(sections, [
    { source: { file, line: 1 }, headings: [], open: 0, checked: 1 },
    { source: { file, line: 5 }, headings: ['A', 'B'], open: 2, checked: 1 },
    { source: { file, line: 7 }, headings: ['A / B'], open: 1, checked: 0 },
    { source: { file: child, line: 3 }, headings: ['A', 'B'], open: 0, checked: 1 },
  ]);
  const how = await howProject({ root });
  assert.doesNotMatch(how.extensions[0]?.guidance?.covers.join(' ') ?? '', /quotes or footnotes/);
  assert.equal(JSON.parse(stats(root, '--json').stdout).sections, undefined);
  const report = stats(root, '--sections', '--json');
  assert.equal(report.status, 0, report.stdout);
  assert.deepEqual(JSON.parse(report.stdout).sections, sections);
  const text = stats(root, '--sections');
  assert.match(text.stdout, /2 open · 1 checked {3}A \/ B {2}\(ROADMAP\.md:5\)/);
  assert.match(text.stdout, /By section\n {2}0 open · 1 checked {3}ROADMAP\.md:1\n/);
  assert.doesNotMatch(text.stdout, /complete|100%/i);
});

test('section columns stay aligned across different count widths', t => {
  const root = setup(t, [
    '# Now', ...Array.from({ length: 10 }, () => '- [ ] Open'),
    '# Done', ...Array.from({ length: 11 }, () => '- [x] Checked'),
  ]);
  const result = stats(root, '--sections');
  assert.equal(result.status, 0, result.stdout);
  assert.ok(result.stdout.includes('  10 open ·  0 checked   Now  (ROADMAP.md:2)'));
  assert.ok(result.stdout.includes('   0 open · 11 checked   Done  (ROADMAP.md:13)'));
});

test('a heading inside a quote, list item or footnote stays inside it', async t => {
  const root = setup(t, [
    '# Release', '## Mac', '',
    '> ### Previous release', '>', '> - [x] Check the archive', '',
    '- ### Signing', '  - [ ] Inspect signature', '- [ ] Check the archive', '',
    'Source[^old]', '', '[^old]:', '    ### Beta', '    - [x] Check the archive', '',
    '- [ ] Tag',
  ]);
  const project = await loadProject({ root });
  const how = await howProject({ root });
  assert.match(how.extensions[0]?.guidance?.covers.join(' ') ?? '', /quotes or footnotes/);
  assert.deepEqual(project.items.map(item => [item.title, item.annotation, item.headings]), [
    ['Check the archive', '[quoted]', ['Release', 'Mac', 'Previous release']],
    ['Inspect signature', undefined, ['Release', 'Mac', 'Signing']],
    ['Check the archive', undefined, ['Release', 'Mac']],
    ['Check the archive', '[footnote]', ['Release', 'Mac', 'Beta']],
    ['Tag', undefined, ['Release', 'Mac']],
  ]);
  const { sections } = computeStats(project);
  assert.deepEqual(sections?.map(section => [section.open, section.checked, section.source.line]), [
    [0, 1, 6], [1, 0, 9], [2, 0, 10], [0, 1, 16],
  ]);
  const result = spawnSync(process.execPath, [cli, 'ready', '--filter', 'completed', '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /\[quoted\] Check the archive .*ROADMAP\.md:6/);
  assert.match(result.stdout, /\[footnote\] Check the archive .*ROADMAP\.md:16/);
});

test('section output distinguishes no checkboxes from incomplete input', t => {
  const root = setup(t, ['# Later', 'No checklist yet.']);
  assert.deepEqual(JSON.parse(stats(root, '--sections', '--json').stdout).sections, []);
  assert.match(stats(root, '--sections').stdout, /diarie how/);
  writeFileSync(join(root, 'ROADMAP.md'), '# Work\n- [x] One\n\n[More](pkg/ROADMAP.md)\n');
  const result = JSON.parse(stats(root, '--sections', '--json').stdout);
  assert.equal(result.sections[0].checked, 1);
  assert.equal(result.coverage[0].state, 'partial');
  assert.match(result.warnings[0], /pkg\/ROADMAP.md/);
  assert.match(stats(root, '--sections').stdout, /Incomplete.*pkg\/ROADMAP.md/);
  const conflict = stats(root, '--sections', '--stale', '--json');
  assert.equal(conflict.status, 1);
  assert.equal(JSON.parse(conflict.stdout).code, 'EUSAGE');
});
