import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { computeStats, loadProject } from 'diarie';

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
  assert.equal(JSON.parse(stats(root, '--json').stdout).sections, undefined);
  const report = stats(root, '--sections', '--json');
  assert.equal(report.status, 0, report.stdout);
  assert.deepEqual(JSON.parse(report.stdout).sections, sections);
  const text = stats(root, '--sections');
  assert.match(text.stdout, /2 open.*1 checked.*ROADMAP\.md:5[^\n\rA\u2028\u2029]*A.*B/);
  assert.doesNotMatch(text.stdout, /complete|100%/i);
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
