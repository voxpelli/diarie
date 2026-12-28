import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { computeStats, loadProject } from 'diarie';
import { readRoadmap } from '../lib/extensions/roadmap/parse.js';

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
  const run = (...args) => spawnSync(process.execPath, [cli, 'ready', '--json', '--root', root, ...args], { encoding: 'utf8' });

  const open = run();
  assert.equal(open.status, 0, open.stderr);
  assert.equal(JSON.parse(open.stdout).candidates.length, 2);

  assert.equal(JSON.parse(open.stdout).contributions, undefined);
  const unavailable = spawnSync(process.execPath, [cli, 'ready', '--json', '--root', root, '--extension', 'liggare'], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  assert.equal(unavailable.status, 1);
  const result = JSON.parse(unavailable.stdout);
  assert.equal(result.contributions[0].code, 'ELIGGARE');
  assert.equal(result.candidates.length, 2);

  const empty = run('--source', 'empty.md');
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), { ready: [], blocked: [], needsAttention: [], candidates: [] });

  const missing = run('--source', 'empty.md', '--source', 'missing.md');
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).code, 'ENOSOURCE');
  assert.equal(run('--filter', 'ready').status, 1);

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
  const run = (...args) => spawnSync(process.execPath, [cli, 'ready', '-j', '--root', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  writeFileSync(config, '{"extensions":["liggare"]}');
  assert.equal(JSON.parse(run().stdout).contributions[0].code, 'ELIGGARE');
  const noExtensions = run('--no-extensions');
  assert.equal(noExtensions.status, 0);
  assert.equal(JSON.parse(noExtensions.stdout).candidates.length, 1);
  // A selected source is required even if contributions are disabled.
  const sourceFailure = run('--source', 'ROADMAP.md', '--source', 'liggare', '--no-extensions');
  assert.equal(sourceFailure.status, 1);
  assert.equal(JSON.parse(sourceFailure.stdout).code, 'EREAD');
  assert.equal(JSON.parse(run('--extension', 'unknown').stdout).code, 'EUSAGE');
  assert.equal(run('--extension', 'liggare', '--no-extensions').status, 1);
  writeFileSync(config, '{"extensions":["./anything.js"]}');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
  assert.equal(JSON.parse(run('--extension', 'liggare').stdout).contributions[0].code, 'ELIGGARE');
  writeFileSync(config, '{');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
});

test('library preserves source order and counts every checkbox', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-project-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const files = ['ROADMAP.md', 'PLAN.md'];
  writeFileSync(join(root, 'ROADMAP.md'), '- [x] First\n- [ ] Later\n');
  writeFileSync(join(root, 'PLAN.md'), '- [x] Second\n');
  const result = await loadProject({ root, sources: files, extensions: [] });
  assert.equal(computeStats(result).total, 3);
  assert.deepEqual(result.items.filter(item => item.checked).map(item => item.source.file), files);
});

test('library orders registered extension dependencies and preserves core data on failure', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-ext-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  const first = { name: 'first', async contribute () { return { due: [] }; } };
  const second = { name: 'second', dependencies: ['first'], async contribute () { throw new Error('offline'); } };
  const project = await loadProject({ root, extensions: [second, first] });
  assert.deepEqual(project.contributions.map(entry => entry.name), ['first', 'second']);
  assert.equal(project.contributions[1]?.error, 'Error: offline');
  assert.equal(project.items.length, 1);
  await assert.rejects(loadProject({ root, extensions: [second] }), { code: 'ECONFIG' });
});

test('hello-world contributes a message through the library and CLI', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-hello-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  const expected = { name: 'hello-world', messages: ['Hello from Diarie!'] };
  const project = await loadProject({ root, extensions: ['hello-world'] });
  assert.deepEqual(project.contributions, [expected]);

  const dependent = {
    name: 'dependent',
    dependencies: ['hello-world'],
    async contribute () { return { messages: ['Loaded after Hello World.'] }; },
  };
  const withDependency = await loadProject({ root, extensions: [dependent] });
  assert.deepEqual(withDependency.contributions.map(entry => entry.name), ['hello-world', 'dependent']);

  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["hello-world"]}');
  const configured = await loadProject({ root });
  assert.deepEqual(configured.contributions, [expected]);

  const result = spawnSync(process.execPath, [cli, 'ready', '--root', root, '--extension', 'hello-world'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Hello from Diarie!/);
});
