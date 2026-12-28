import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { doTheWork } from '../lib/commands/list.js';
import { readRoadmap } from '../lib/roadmap.js';

const markdown = [
  '---',
  'example: |',
  '  - [ ] Frontmatter example',
  '---',
  '# Current',
  '### Verification',
  '- [ ] **Confirm** #42 in [the issue][issue].',
  '  Follow up with [notes](notes.md).',
  '  - [X] Capture voxpelli/project#17 using `#999`.',
  'Ordinary prose.',
  '',
  '```md',
  '- [ ] A code example',
  '```',
  '',
  '## Later',
  '> - [ ] Deferred consideration.',
  '',
  '[issue]: https://github.com/voxpelli/project/issues/42',
].join('\n');

test('reads actual checkboxes with location, heading context and written references', () => {
  assert.deepEqual(readRoadmap('ROADMAP.md', markdown), [
    {
      title: 'Confirm #42 in the issue. Follow up with notes.',
      checked: false,
      headings: ['Current', 'Verification'],
      source: { file: 'ROADMAP.md', line: 7 },
      issueRefs: ['#42'],
      links: ['https://github.com/voxpelli/project/issues/42', 'notes.md'],
    },
    {
      title: 'Capture voxpelli/project#17 using #999. Ordinary prose.',
      checked: true,
      headings: ['Current', 'Verification'],
      source: { file: 'ROADMAP.md', line: 9 },
      issueRefs: ['voxpelli/project#17'],
      links: [],
    },
    {
      title: 'Deferred consideration.',
      checked: false,
      headings: ['Current', 'Later'],
      source: { file: 'ROADMAP.md', line: 17 },
      issueRefs: [],
      links: [],
    },
  ]);
});

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

test('CLI reports selected checkboxes without writes and distinguishes absent sources from empty ones', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-roadmap-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), markdown);
  writeFileSync(join(root, 'empty.md'), '# Intent only\n');
  /**
   * @param {string[]} args
   * @returns {import('node:child_process').SpawnSyncReturns<string>}
   */
  const run = (...args) => spawnSync(process.execPath, [cli, 'list', '--json', '--root', root, ...args], { encoding: 'utf8' });

  const open = run('--state', 'open');
  assert.equal(open.status, 0, open.stderr);
  assert.equal(JSON.parse(open.stdout).items.length, 2);

  assert.equal(JSON.parse(open.stdout).liggare, undefined);
  const unavailable = spawnSync(process.execPath, [cli, 'list', '--json', '--root', root, '--extension', 'liggare'], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  assert.equal(unavailable.status, 1);
  const result = JSON.parse(unavailable.stdout);
  assert.equal(result.liggare.code, 'ELIGGARE');
  assert.equal(result.items.length, 3);

  const empty = run('empty.md');
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), { sources: ['empty.md'], items: [] });

  const missing = run('empty.md', 'missing.md');
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).code, 'ENOSOURCE');
  assert.equal(run('--state', 'ready').status, 1);

  assert.deepEqual(readdirSync(root).toSorted(), ['ROADMAP.md', 'empty.md']);
  assert.equal(readFileSync(join(root, 'ROADMAP.md'), 'utf8'), markdown);
});

test('extension selection is rooted, explicit and limited to built-ins', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-config-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const config = join(root, 'diarie.config.json');
  /**
   * @param {string[]} args
   * @returns {import('node:child_process').SpawnSyncReturns<string>}
   */
  const run = (...args) => spawnSync(process.execPath, [cli, 'list', '-j', '--root', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  writeFileSync(config, '{"extensions":["liggare"]}');
  assert.equal(JSON.parse(run().stdout).liggare.code, 'ELIGGARE');
  assert.equal(run('--no-extensions').status, 0);
  assert.equal(JSON.parse(run('--extension', 'unknown').stdout).code, 'EUSAGE');
  assert.equal(run('--extension', 'liggare', '--no-extensions').status, 1);
  writeFileSync(config, '{"extensions":["./anything.js"]}');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
  assert.equal(JSON.parse(run('--extension', 'liggare').stdout).liggare.code, 'ELIGGARE');
  writeFileSync(config, '{');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
});

test('list keeps file order and counts every checkbox before filtering', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-list-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const files = ['ROADMAP.md', 'PLAN.md'];
  writeFileSync(join(root, 'ROADMAP.md'), '- [x] First\n- [ ] Later\n');
  writeFileSync(join(root, 'PLAN.md'), '- [x] Second\n');
  const result = await doTheWork({ root, files, state: 'checked', version: 'test' });
  assert.equal(result.total, 3);
  assert.deepEqual(result.items.map(item => item.source.file), files);
  assert.deepEqual(result.items.map(item => item.title), ['First', 'Second']);
});
