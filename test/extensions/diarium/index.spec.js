import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import parser from 'js-yaml';
import {
  computeReady, computeStats, howProject, lintProject, loadProject, loadTasksWithWarnings,
} from 'diarie';
import { TRACKER_DIRS } from '../../../lib/extensions/diarium/schema.js';

/** @import { TestContext } from 'node:test' */

/**
 * @param {TestContext} t
 * @param {string} yaml
 * @param {string} markdown
 * @returns {string}
 */
function setup (t, yaml, markdown) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-yaml-extension-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tasks-main.yml'), yaml);
  writeFileSync(join(root, 'ROADMAP.md'), markdown);
  return root;
}

const yaml = [
  'tasks:',
  '  - {id: A, title: Ready, status: pending, type: task}',
  '  - {id: B, title: Blocked, status: pending, type: task, deps: [A]}',
  '  - {id: C, title: Claimed, status: in_progress, type: task, updated: "2000-01-01"}',
].join('\n') + '\n';

test('YAML and Markdown load together in either order with separate readiness and stats', async t => {
  const root = setup(t, yaml, '- [ ] Candidate\n- [x] Checked\n');
  const byDefault = await loadProject({ root, extensions: [] });
  assert.deepEqual(byDefault.extensions, ['diarium', 'roadmap']);
  await assert.rejects(loadProject({ root, only: ['diarium', 'diarium'] }), { code: 'EUSAGE' });

  for (const only of [['diarium', 'roadmap'], ['roadmap', 'diarium']]) {
    const project = await loadProject({ root, only });
    assert.equal(project.validation.fileCount, 2);
    assert.deepEqual(project.validation.errors, []);
    const { blocked, candidates, ready } = computeReady(project);
    assert.deepEqual(ready.map(task => task.id), ['main/A']);
    assert.deepEqual(blocked.map(task => task.id), ['main/B']);
    assert.deepEqual(candidates?.map(item => item.title), ['Candidate']);
    const stats = computeStats(project);
    assert.equal(stats.total, 3);
    assert.equal(Object.values(stats.byStatus).reduce((sum, count) => sum + count, 0), stats.total);
    assert.equal(stats.ready, 1);
    assert.equal(stats.byStatus['pending'], 2);
    assert.equal(stats.byStatus['completed'], 0);
    assert.deepEqual(stats.stale, ['main/C']);
    assert.deepEqual(stats.checklist, { total: 2, open: 1, checked: 1 });
    assert.deepEqual(stats.sections, [{ source: { file: 'ROADMAP.md', line: 1 }, headings: [], open: 1, checked: 1 }]);
  }
  const graphOnly = await loadProject({ root, only: ['diarium'] });
  assert.equal(computeReady(graphOnly).candidates, undefined);
  assert.equal(computeStats(graphOnly).checklist, undefined);
  assert.equal(computeStats(graphOnly).sections, undefined);

  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const run = spawnSync(process.execPath, [
    cli, 'stats', '--root', root, '--only', 'diarium', '--only', 'roadmap',
  ], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /^total 3 {2}ready 1 {2}blocked 1 {2}stale 1/m);
  assert.match(run.stdout, /^checklist 2 {2}open candidates 1 {2}checked 1/m);
});

test('YAML contributes graph validation through the extension contract', async t => {
  const invalidYaml = yaml.replace('deps: [A]', 'deps: [missing]') +
    '  - {title: Dropped, status: pending, type: task}\n';
  const root = setup(t, invalidYaml, '# Empty\n');
  const only = ['roadmap', 'diarium'];
  const project = await loadProject({ root, only });
  assert.deepEqual(computeReady(project).candidates, []);
  const errors = project.validation.errors.join('\n');
  assert.match(errors, /dep "main\/missing" does not exist/);
  assert.match(errors, /missing required field: id/);
  assert.equal(project.tasks.length, 3);
  const info = await howProject({ root, only });
  assert.deepEqual(info.extensions.map(entry => entry.name), ['roadmap', 'diarium']);
  assert.deepEqual(info.extensions.map(entry => entry.displayName), ['Markdown roadmap', 'Diarium']);
  assert.match(info.extensions[1]?.guidance?.covers.join('\n') ?? '', /dependencies/);
});

test('missing and unusable IDs leave one gap per file without losing valid siblings', async t => {
  const root = setup(t, yaml + '  - {title: Lost}\n  - {id: 42, title: Also lost}\n', '- [ ] Check\n');
  const project = await loadProject({ root });
  assert.equal(project.tasks.length, 3);
  assert.equal(project.items.length, 1);
  const gaps = project.coverage.filter(entry => entry.state !== 'complete');
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.reason, 'rows are missing from tasks-main.yml');
  const report = await lintProject({ root });
  assert.equal(report.incomplete?.length, 1);
  assert.match(report.incomplete?.[0] ?? '', /tasks-main\.yml/);
});

test('the graph and its validation describe the same version of each file', async t => {
  const root = setup(t, yaml, '');
  const file = join(root, TRACKER_DIRS[0], 'tasks', 'tasks-main.yml');
  const original = parser.load;
  t.mock.method(parser, 'load', (/** @type {string} */ input) => {
    const doc = original(input);
    if (input === yaml) writeFileSync(file, 'tasks: [\n');
    return doc;
  });
  const first = await loadProject({ root, only: ['diarium'] });
  assert.equal(first.tasks.length, 3);
  assert.deepEqual(first.validation.errors, []);
  const next = await loadProject({ root, only: ['diarium'] });
  assert.equal(next.tasks.length, 0);
  assert.match(next.validation.errors.join('\n'), /invalid YAML/);
});

test('a misspelled dependency stays visible in the library and fails validation and strict readiness', async t => {
  const root = setup(t, yaml.replace('deps: [A]', 'depps: [A]'), '- [ ] Candidate\n');
  const { tasks, warnings } = await loadTasksWithWarnings(root);
  assert.equal(tasks.length, 3);
  assert.match(warnings.join('\n'), /tasks-main\.yml.*main\/B.*unknown field "depps" is ignored/);
  const errors = ['main: task B: unknown field "depps" is ignored'];
  const lint = await lintProject({ root });
  assert.deepEqual(lint.errors, errors);
  const project = await loadProject({ root });
  assert.deepEqual(project.validation.errors, errors.map(message => `diarium: ${message}`));
  assert.deepEqual(project.warnings, []);
  assert.equal(computeReady(project).candidates?.length, 1);
  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  for (const args of [['validate'], ['ready', '--strict']]) {
    const run = spawnSync(process.execPath, [cli, ...args, '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr || run.stdout);
    assert.deepEqual(JSON.parse(run.stdout).errors, args[0] === 'validate' ? errors : project.validation.errors);
  }
  const markdown = await lintProject({ root, only: ['roadmap'] });
  assert.deepEqual(markdown.errors, []);
});
