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
  computeReady, computeStats, filterProject, howProject, lintProject, loadProject, loadTasksWithWarnings, slugOf,
} from 'diarie';
import { TRACKER_DIRS } from '../../../lib/extensions/diarium/schema.js';

test('slugOf recognises task basenames and declines unrelated file names', () => {
  assert.equal(slugOf('tasks-Ärende.yml'), 'Ärende');
  assert.equal(slugOf('tasks-v1.2.yaml'), 'v1.2');
  for (const name of ['tasks-.yml', 'notes.yaml', 'tasks-demo.yml.bak', 'tasks-dir/file.yml']) {
    assert.equal(slugOf(name), '');
  }
});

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
    const { blocked, items, ready } = computeReady(project);
    assert.deepEqual(ready.map(task => task.id), ['main/A']);
    assert.deepEqual(blocked.map(task => task.id), ['main/B']);
    assert.deepEqual(items?.map(item => item.title), ['Candidate']);
    const pending = filterProject(project, 'pending');
    assert.deepEqual(pending.items, items);
    assert.equal(pending.tasks.length, 2, 'the pending list includes the blocked task too');
    const { checklist, graph: stats, sections } = computeStats(project);
    assert.ok(stats);
    assert.equal(stats.total, 3);
    assert.equal(Object.values(stats.byStatus).reduce((sum, count) => sum + count, 0), stats.total);
    assert.equal(stats.ready, 1);
    assert.equal(stats.byStatus['pending'], 2);
    assert.equal(stats.byStatus['completed'], 0);
    assert.deepEqual(stats.stale, ['main/C']);
    assert.deepEqual(checklist, { total: 2, open: 1, checked: 1 });
    assert.deepEqual(sections, [{ source: { file: 'ROADMAP.md', line: 1 }, headings: [], open: 1, checked: 1 }]);
  }
  const graphOnly = await loadProject({ root, only: ['diarium'] });
  assert.equal(computeReady(graphOnly).items, undefined);
  assert.equal(computeStats(graphOnly).checklist, undefined);
  assert.equal(computeStats(graphOnly).sections, undefined);

  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const run = spawnSync(process.execPath, [
    cli, 'stats', '--root', root, '--only', 'diarium', '--only', 'roadmap',
  ], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /^total 3 {2}ready 1 {2}blocked 1 {2}stale 1/m);
  assert.match(run.stdout, /^Checklist {3}2 total · 1 open · 1 checked/m);
});

test('YAML contributes graph validation through the extension contract', async t => {
  const invalidYaml = yaml.replace('deps: [A]', 'deps: [missing]') +
    '  - {title: Dropped, status: pending, type: task}\n';
  const root = setup(t, invalidYaml, '# Empty\n');
  const only = ['roadmap', 'diarium'];
  const project = await loadProject({ root, only });
  assert.deepEqual(computeReady(project).items, []);
  const errors = project.validation.errors.join('\n');
  assert.match(errors, /dep "main\/missing" does not exist/);
  assert.match(errors, /missing required field: id/);
  assert.equal(project.tasks.length, 3);
  const info = await howProject({ root, only });
  assert.deepEqual(info.extensions.map(entry => entry.name), ['roadmap', 'diarium']);
  assert.deepEqual(info.extensions.map(entry => entry.displayName), ['Markdown roadmap', 'Diarium']);
  assert.match(info.extensions[1]?.guidance?.covers.join('\n') ?? '', /dependencies/);
});

for (const store of TRACKER_DIRS) {
  test(`how names the files and record limits of the selected ${store} store`, async t => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-how-store-'));
    t.after(() => rmSync(root, { force: true, recursive: true }));
    const tasks = join(store, 'tasks', 'tasks-release.yaml');
    mkdirSync(join(root, store, 'tasks'), { recursive: true });
    writeFileSync(join(root, tasks), yaml);

    const describe = async () => {
      const { extensions } = await howProject({ root, only: ['diarium'] });
      return extensions[0]?.guidance;
    };
    const plan = await describe();
    assert.deepEqual(plan?.files, [tasks]);
    assert.deepEqual(plan?.limitations, []);

    const decisions = join(store, 'decisions');
    mkdirSync(join(root, decisions));
    for (const id of ['one', 'two', 'three', 'four']) {
      writeFileSync(join(root, decisions, `${id}.md`), [
        '---', `id: ${id}`, `title: Decision ${id}`, 'type: decision', 'status: pending', '---',
        'Accepted after review.',
      ].join('\n'));
    }
    const withRecords = await describe();
    const [limit] = withRecords?.limitations ?? [];
    assert.match(limit?.description ?? '', /decision history/);
    assert.deepEqual(limit?.locations, ['four', 'one', 'three'].map(id => ({
      file: join(decisions, `${id}.md`), line: 1,
    })));
    assert.equal(limit?.additionalLocations, 1);

    const document = join(store, 'docs', 'design.md');
    mkdirSync(join(root, store, 'docs'));
    writeFileSync(join(root, document), '---\nid: design\ntype: doc\ntitle: Design\nstatus: pending\n---\n');
    mkdirSync(join(root, store, 'decisons'));
    writeFileSync(join(root, store, 'tasks', 'typo.yaml'), yaml);
    const ignored = await describe();
    assert.deepEqual(ignored?.files, [tasks]);
    assert.equal(ignored?.limitations[0]?.effect, 'omitted');
    const documentLimit = ignored?.limitations.find(item => item.description.includes('document contents'));
    assert.deepEqual(documentLimit?.locations, [{ file: document, line: 1 }]);
    assert.ok(ignored?.limitations.some(item => item.description.includes('typo.yaml') && item.description.includes('decisons')));
  });
}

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
  assert.equal(computeReady(project).items?.length, 1);
  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  for (const args of [['validate'], ['ready', '--strict']]) {
    const run = spawnSync(process.execPath, [cli, ...args, '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(run.status, 2, run.stderr || run.stdout);
    assert.deepEqual(JSON.parse(run.stdout).errors, args[0] === 'validate' ? errors : project.validation.errors);
  }
  const markdown = await lintProject({ root, only: ['roadmap'] });
  assert.deepEqual(markdown.errors, []);
});

test('a recursive YAML alias in a rejected field leaves the other work readable', async t => {
  const root = setup(t, [
    'tasks:',
    '  - {id: A, type: task, title: A, status: pending, agent: &who {name: *who}}',
    '  - {id: B, type: task, title: B, status: pending}',
  ].join('\n'), '- [ ] Review\n');
  const project = await loadProject({ root });
  const result = await lintProject({ root });
  assert.deepEqual(project.validation.errors, result.errors.map(message => `diarium: ${message}`));
  assert.match(result.errors.join('\n'), /task A: invalid agent .*repeated reference/);
  const loaded = await loadTasksWithWarnings(root);
  assert.match(loaded.warnings.join('\n'), /main\/A: invalid agent .*Check ownership/);
  assert.deepEqual(loaded.tasks.map(task => task.id), ['main/A', 'main/B']);

  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const run = spawnSync(process.execPath, [cli, 'ready', '--strict', '--root', root, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stdout);
  const answer = JSON.parse(run.stdout);
  assert.deepEqual(answer.errors, project.validation.errors);
  assert.equal(answer.ready[1].id, 'main/B');
  assert.equal(answer.items[0].title, 'Review');
});

test('validate can flag the label before the last child stops blocking its parent', async t => {
  const parent = '  - {id: P, title: Parent, type: task, status: pending, labels: [Epic]}\n';
  const child = '  - {id: C, title: Child, type: task, status: pending, parent: P, acceptance_criteria: [tests]}\n';
  const root = setup(t, 'tasks:\n' + parent + child, '');
  const options = { root, only: ['diarium'] };
  const report = await lintProject(options);
  assert.deepEqual(report.errors, []);
  assert.match(report.warnings.join('\n'), /main: task P: label "Epic".*container/);
  const project = await loadProject(options);
  assert.deepEqual(project.warnings, [], 'the label suggestion is advisory');
  const first = computeReady(project);
  assert.deepEqual(first.blocked.map(row => row.id), ['main/P']);

  const file = join(root, TRACKER_DIRS[0], 'tasks', 'tasks-main.yml');
  const complete = 'tasks:\n' + parent + child.replace('pending', 'completed');
  writeFileSync(file, complete);
  assert.deepEqual(computeReady(await loadProject(options)).ready.map(row => row.id), ['main/P']);

  writeFileSync(file, complete.replace('Epic', 'epic'));
  const fixed = await lintProject(options);
  assert.deepEqual(fixed.warnings, []);
  assert.deepEqual(computeReady(await loadProject(options)).needsAttention.map(row => row.id), ['main/P']);
});

test('a misspelled task directory signals omitted work to strict readiness', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-stray-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, TRACKER_DIRS[0], 'taks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tasks-backlog.yml'), yaml);
  const project = await loadProject({ root });
  assert.equal(project.diagnostics[0]?.effect, 'omitted');
  assert.match(project.coverage[0]?.claim ?? '', /0 matching files.*1 other entry skipped/);
  assert.match(project.warnings[0] ?? '', /taks\/.*unrecognized directory/);
  const report = await lintProject({ root });
  assert.deepEqual(report.warnings, [project.diagnostics[0]?.message]);

  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'ready', '--strict', '--json', '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 2, result.stdout);
  assert.deepEqual(JSON.parse(result.stdout).warnings, project.warnings);
});

test('coverage counts matching files and distinguishes an ignored entry from an empty task list', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-unmatched-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.draft.yml'), yaml);
  const empty = await loadProject({ root });
  assert.match(empty.coverage[0]?.claim ?? '', /0 matching files/);
  assert.deepEqual(empty.diagnostics, []);

  writeFileSync(join(dir, 'task-main.yml'), yaml);
  const skipped = await loadProject({ root });
  assert.match(skipped.coverage[0]?.claim ?? '', /0 matching files.*1 .*skipped/);
  assert.equal(skipped.diagnostics.length, 1);
  assert.equal(skipped.diagnostics[0]?.effect, 'omitted');
  assert.match(skipped.warnings[0] ?? '', /task-main\.yml/);
  const standalone = await loadTasksWithWarnings(root);
  const report = await lintProject({ root });
  assert.deepEqual(report.warnings, standalone.warnings);
  assert.equal(report.warnings.length, 1);

  writeFileSync(join(dir, 'tasks-backlog.yaml'), 'tasks: []\n');
  const present = await loadProject({ root });
  assert.match(present.coverage[0]?.claim ?? '', /1 matching file, 1 other entry skipped/);
  assert.deepEqual(present.tasks, []);
  assert.equal(present.warnings.length, 1);
});

test('invalid bytes cannot become a title or a clean record', async t => {
  const root = setup(t, yaml, '');
  const store = join(root, TRACKER_DIRS[0]);
  writeFileSync(join(store, 'tasks', 'tasks-other.yml'), Buffer.from(yaml.replace('Ready', 'café'), 'latin1'));
  mkdirSync(join(store, 'decisions'));
  writeFileSync(join(store, 'decisions', 'D.md'), Buffer.from('---\nid: D\ntitle: café\ntype: decision\nstatus: pending\n---\n', 'latin1'));
  const project = await loadProject({ root, only: ['diarium'] });
  assert.equal(project.tasks.length, 3);
  assert.equal(project.coverage[0]?.state, 'partial');
  const report = await lintProject({ root });
  assert.equal(report.errors.filter(message => /UTF-8/.test(message)).length, 2);
});
