/**
 * Whole-command checks that a broken row or file still shows up in the answer.
 *
 * `computeReady` handles these cases and is tested directly. What went wrong was the step BEFORE it,
 * which removed the rows, so every case here goes through the CLI.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';

import { computeStats, lintProject, loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { computeReady, filterProject } from '../lib/project-compute.js';
import { resolveProject } from '../lib/project.js';

/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

/**
 * @param {TestContext} t
 * @param {Record<string, string>} files store-relative
 * @returns {string}
 */
function store (t, files) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-integrity-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, TRACKER_DIRS[0], 'tasks'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    const file = join(root, TRACKER_DIRS[0], name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  }
  return root;
}

/**
 * @param {string} root
 * @param {string[]} args
 * @returns {{status:number|null,stdout:string,stderr:string}}
 */
function run (root, ...args) {
  const { status, stderr, stdout } = spawnSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' });
  return { status, stdout, stderr };
}

test('a task whose parent does not exist needs attention and is never ready', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: T-1, title: Child, status: pending, type: task, parent: TYPO}\n' });
  const result = JSON.parse(run(root, 'ready', '--json').stdout);
  assert.deepEqual(result.ready, []);
  assert.match(result.needsAttention[0].reason, /parent a\/TYPO \(missing\)/);
  assert.match(run(root, 'ready').stdout, /needs attention: parent a\/TYPO/);
  assert.equal(JSON.parse(run(root, 'stats', '--json').stdout).graph.ready, 0);
});

test('duplicate rows are counted, listed, and keep blocking what depends on them', t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: P, title: Parent, status: pending, type: task}\n' +
      '  - {id: A, title: One, status: pending, type: task, parent: P}\n' +
      '  - {id: A, title: Two, status: in_progress, type: task, updated: "2020-01-01"}\n',
  });
  const stats = JSON.parse(run(root, 'stats', '--json').stdout);
  assert.equal(stats.graph.total, 3);
  assert.match(stats.errors.join('\n'), /duplicate id/);
  const stale = JSON.parse(run(root, 'stats', '--stale', '--json').stdout);
  assert.deepEqual(stale.stale, ['a/A']);
  assert.match(stale.errors.join('\n'), /duplicate id/);
  assert.deepEqual(JSON.parse(run(root, 'ready', '--json').stdout).ready, [], 'the parent still has an open child');
  assert.match(run(root, 'ready').stdout, /needs attention: duplicate id/);
  assert.equal(JSON.parse(run(root, 'ready', '--filter', 'pending', '--json').stdout).tasks.length, 2);
});

test('an unreadable decision fails validate and leaves the task graph readable', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: T-1, title: Fine, status: pending, type: task}\n' });
  // A directory link would be listed as a stray. A dangling link is a file that cannot be read.
  const made = spawnSync(process.execPath, ['-e', `
    const fs = require('node:fs');
    fs.mkdirSync(process.argv[1], { recursive: true });
    fs.symlinkSync('/nowhere/at/all', process.argv[1] + '/x.md');
  `, join(root, TRACKER_DIRS[0], 'decisions')]);
  if (made.status !== 0) return t.skip('no symlinks here');
  const ready = run(root, 'ready', '--json');
  assert.equal(ready.status, 0, ready.stdout);
  assert.equal(JSON.parse(ready.stdout).ready[0].id, 'a/T-1');
  const validate = run(root, 'validate');
  assert.equal(validate.status, 2);
  assert.match(validate.stdout, /decisions\/x\.md: cannot be read/);
});

test('a filesystem failure is EREAD, not a malformed extension', t => {
  const root = store(t, { decisions: 'a file where a directory belongs\n' });
  const result = run(root, 'ready', '--json');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).code, 'EREAD');
});

for (const [why, body] of Object.entries({
  'has no tasks key': 'task:\n  - {id: T-1, title: Lost, status: pending, type: task}\n',
  'is a bare list': '- {id: T-1, title: Lost, status: pending, type: task}\n',
  'is invalid YAML': 'tasks: [\n',
})) {
  test(`stats says so when a task file ${why}`, t => {
    const root = store(t, { 'tasks/tasks-a.yml': body });
    const json = JSON.parse(run(root, 'stats', '--json').stdout);
    assert.equal(json.coverage[0].state, 'partial');
    assert.match(json.warnings.join('\n'), /tasks-a\.yml: .*MISSING from every count/);
    assert.match(run(root, 'stats').stdout, /^Incomplete .*tasks-a\.yml/m);
    assert.equal(run(root, 'ready', '--strict').status, 2);
  });
}

test('the archive migrate writes is not a stray', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n', '_archive/bd-final-export.jsonl': '{}\n' });
  assert.deepEqual(JSON.parse(run(root, 'validate', '--json').stdout), { clean: true, errors: [], warnings: [] });
});

/**
 * @param {string} name
 * @param {unknown[]} facts
 * @returns {{name:string,readSnapshot:() => Promise<ReturnType<typeof parseSnapshot>>}}
 */
function source (name, facts) {
  return {
    name,
    readSnapshot: async () => parseSnapshot({
      protocol: 1,
      provider: name,
      scope: name,
      facts,
      diagnostics: [],
      coverage: [{ scope: name, claim: 'all', state: 'complete' }],
    }),
  };
}
const at = { file: 'f.yml', start: 1, end: 1, unit: 'line' };

/**
 * @param {string} id
 * @param {string} [entity]
 * @returns {unknown}
 */
const declare = (id, entity = 'task') => ({
  kind: 'declaration', entity, key: { namespace: 'n', id }, payload: { status: 'pending', type: 'task' }, at,
});

/**
 * @param {string} relation
 * @param {string} from
 * @param {string} to
 * @returns {unknown}
 */
const relate = (relation, from, to) => ({
  kind: 'relation', relation, from: { namespace: 'n', id: from }, to: { namespace: 'n', id: to }, at,
});

/**
 * @param {string} unit
 * @returns {unknown}
 */
const observe = unit => ({
  kind: 'observation',
  role: 'checklist',
  nativeId: unit,
  payload: { title: unit, checked: false, headings: [], links: [], issueRefs: [] },
  at: { file: 'a.md', start: 500, end: 501, unit },
});
test('validate sees what only shows once sources are combined', async () => {
  const cases = /** @type {const} */ ([
    [/duplicate declaration/, [source('one', [declare('A')]), source('two', [declare('A')])]],
    [/missing declaration/, [source('one', [declare('A'), relate('depends-on', 'A', 'Z')])]],
    [/combined graph cycle/, [
      source('one', [declare('A'), relate('depends-on', 'A', 'B')]),
      source('two', [declare('B'), relate('depends-on', 'B', 'A')]),
    ]],
    [/conflicting parents "n\/P1" and "n\/P2"/, [
      source('one', [declare('P1'), declare('P2'), declare('C'), relate('contains', 'P1', 'C'), relate('contains', 'P2', 'C')]),
    ]],
  ]);
  for (const [expected, sources] of cases) {
    const options = { root: tmpdir(), only: [...sources] };
    const project = await loadProject(options);
    assert.match(project.validation.errors.join('\n'), expected);
    const report = await lintProject(options);
    assert.match(report.errors.join('\n'), expected);
  }
});

test('conflicting containment never turns a milestone into a prerequisite', async () => {
  const milestone = { kind: 'declaration', entity: 'task', key: { namespace: 'n', id: 'M' }, payload: { type: 'milestone', status: 'pending' }, at };
  const a = source('first', [declare('A'), milestone, relate('contains', 'A', 'M')]);
  const b = source('second', [declare('B'), relate('contains', 'B', 'M')]);
  for (const only of [[a, b], [b, a]]) {
    const project = await loadProject({ root: tmpdir(), only });
    assert.match(project.validation.errors.join(' '), /conflicting parents/);
    assert.deepEqual(computeReady(project).ready.map(task => task.id).toSorted(), ['n/A', 'n/B']);
  }
});

test('a task with two parents is held back by both, and holds both back', async () => {
  const parents = [declare('P1'), declare('C'), relate('contains', 'P1', 'C')];
  for (const [facts, expected] of /** @type {const} */ ([
    [[...parents, declare('P2'), relate('contains', 'P2', 'C')], ['n/C']],
    [[...parents, relate('contains', 'Z', 'C')], []],
  ])) {
    const project = await loadProject({ root: tmpdir(), only: [source('one', [...facts])] });
    assert.deepEqual(computeReady(project).ready.map(({ id }) => id), expected);
  }
});

test('a task is not ready when something inside it is stated but never declared', async () => {
  const project = await loadProject({
    root: tmpdir(), only: [source('one', [declare('A'), relate('contains', 'A', 'Z'), declare('B')])],
  });
  const { needsAttention, ready } = computeReady(project);
  assert.deepEqual(ready.map(({ id }) => id), ['n/B']);
  assert.match(needsAttention[0]?.reason ?? '', /n\/Z \(missing\)/);
});

test('a cycle inside one custom source is reported', async () => {
  const cyclic = source('one', [
    declare('A'), declare('B'), declare('C'),
    relate('depends-on', 'A', 'B'), relate('depends-on', 'B', 'A'), relate('depends-on', 'C', 'A'),
  ]);
  const options = { root: tmpdir(), only: [cyclic] };
  const project = await loadProject(options);
  assert.match(project.validation.errors.join('\n'), /graph cycle involving declaration "n\/[AB]"/);
  const report = await lintProject(options);
  assert.match(report.errors.join('\n'), /graph cycle/);
});

test('each independent cycle names a closed path and the source of a blocking edge', async () => {
  const sources = [
    source('one', [declare('A'), declare('B'), relate('depends-on', 'A', 'B'), relate('contains', 'B', 'A')]),
    source('two', [declare('C'), declare('D'), relate('depends-on', 'C', 'D'), relate('depends-on', 'D', 'C')]),
  ];
  for (const only of [sources, sources.toReversed()]) {
    const options = { root: tmpdir(), only };
    const project = await loadProject(options);
    const { errors } = await lintProject(options);
    assert.deepEqual(errors, project.validation.errors);
    assert.equal(errors.length, 2);
    assert.match(errors.join('\n'), /f.yml:1: .*n\/A → n\/B ⊃ n\/A/);
    assert.match(errors.join('\n'), /f.yml:1: .*n\/C → n\/D → n\/C/);
  }
});

test('a local error cannot hide a cycle closed by another provider', async t => {
  const root = store(t, {
    'tasks/tasks-n.yml': 'tasks:\n' +
      '  - {id: A, title: A, status: pending, type: task, deps: [B]}\n' +
      '  - {id: B, title: B, status: pending, type: task, typo: true}\n',
  });
  const external = source('one', [relate('depends-on', 'B', 'A')]);
  for (const only of [['diarium', external], [external, 'diarium']]) {
    const options = { root, only };
    const { errors } = await lintProject(options);
    assert.match(errors.join('\n'), /unknown field "typo"/);
    assert.match(errors.join('\n'), /f.yml:1: .*n\/B → n\/A → n\/B/);
    const { validation } = await loadProject(options);
    assert.deepEqual(validation.errors.filter(error => error.includes('cycle')), errors.filter(error => error.includes('cycle')));
  }
});

test('a cycle Diarium already reported is not reported twice, and does not hide another', async t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, title: A, status: pending, type: task, deps: [B]}\n' +
      '  - {id: B, title: B, status: pending, type: task, deps: [A]}\n',
  });
  const alone = await lintProject({ root, extensions: [] });
  assert.equal(alone.errors.filter(error => /cycle/.test(error)).length, 1);
  const other = source('one', [declare('X'), declare('Y'), relate('depends-on', 'X', 'Y'), relate('depends-on', 'Y', 'X')]);
  const both = await lintProject({ root, extensions: [other] });
  assert.equal(both.errors.filter(error => /cycle/.test(error)).length, 2);
});

test('a long dependency chain is not a cycle and does not exhaust the stack', async () => {
  const ids = Array.from({ length: 20_000 }, (_, i) => `T${i}`);
  const chain = source('one', [
    ...ids.map(id => declare(id)),
    ...ids.slice(1).map((id, i) => relate('depends-on', ids[i] ?? '', id)),
  ]);
  const report = await lintProject({ root: tmpdir(), only: [chain] });
  assert.deepEqual(report.errors, []);
});

test('an offset span gives no line, rather than a wrong one', async () => {
  const project = await loadProject({
    root: tmpdir(), only: [source('one', ['utf8', 'utf16', 'line'].map(unit => observe(unit)))],
  });
  assert.deepEqual(project.items.map(item => item.source), [{ file: 'a.md' }, { file: 'a.md' }, { file: 'a.md', line: 500 }]);
  const { checklistLines } = await import('../lib/source-links.js');
  assert.match(checklistLines(tmpdir(), project.items).join('\n'), /utf8 \u2014 a\.md\n/);
});

test('a path that cannot be inspected is EREAD with a JSON answer', t => {
  const root = store(t, {});
  const loop = join(root, 'loop');
  try {
    symlinkSync('loop', loop);
  } catch {
    return t.skip('no symlinks here');
  }
  for (const command of ['ready', 'stats', 'validate', 'how']) {
    const result = run(loop, command, '--json');
    assert.equal(result.status, 1, command);
    assert.equal(JSON.parse(result.stdout).code, 'EREAD', command);
  }
});

test('an epic declaration is a container without also needing the label', async () => {
  const project = await loadProject({ root: tmpdir(), only: [source('one', [declare('E', 'epic')])] });
  assert.deepEqual(computeReady(project).ready, []);
});

test('a contribution can say it is partial, and strict listens', async t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n' });
  const { doTheWork } = await import('../lib/commands/ready.js');
  const extension = {
    name: 'capped',
    contribute: async () => ({
      reminders: [],
      coverage: [{ scope: 'ledger', claim: 'all', state: /** @type {const} */ ('partial'), reason: 'capped' }],
    }),
  };
  const project = await loadProject({ root, extensions: [extension] });
  assert.equal(project.contributions[0]?.coverage?.[0]?.state, 'partial');
  const { contributionLines } = await import('../lib/source-links.js');
  assert.match(contributionLines(root, project.contributions).join('\n'), /Incomplete \(partial\) — ledger: capped/);
  const work = await doTheWork({ project: await resolveProject({ root, extensions: [extension] }), filter: undefined });
  assert.equal(work.unsound, true);
});

test('a missing diarie-liggare names the package to install', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n' });
  // The workspace always links the package, so refuse to resolve it.
  const hook = `data:text/javascript,${encodeURIComponent(`
    import { registerHooks } from 'node:module';
    registerHooks({ resolve (specifier, context, next) {
      if (specifier !== 'diarie-liggare') return next(specifier, context);
      // As Node does: \`require\` has a code of its own. Node 24 sends that through here too.
      const code = context.conditions.includes('require') ? 'MODULE_NOT_FOUND' : 'ERR_MODULE_NOT_FOUND';
      throw Object.assign(new Error("Cannot find package 'diarie-liggare'"), { code });
    } });
  `)}`;
  for (const [args, status] of /** @type {const} */ ([
    [['ready', '--json'], 0],
    [['ready', '--json', '--extension', 'liggare'], 1],
    [['ready', '--json', '--only', 'liggare'], 1],
  ])) {
    const result = spawnSync(process.execPath, ['--import', hook, cli, ...args, '--root', root], { encoding: 'utf8' });
    assert.equal(result.status, status, result.stdout + result.stderr);
    if (status === 0) continue;
    const { code, error } = JSON.parse(result.stdout);
    assert.equal(code, 'ECONFIG');
    assert.match(error, /npm install --save-dev diarie-liggare/);
  }
});

test('text reports problems once and JSON repeats only its own diagnostics on stderr', t => {
  const rejected = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: T-1, title: 42, status: pending, type: task}\n' });
  for (const args of [['ready'], ['ready', '--blocked'], ['ready', '--filter', 'pending'], ['stats'], ['stats', '--stale'], ['reconcile'], ['validate']]) {
    const { stderr, stdout } = run(rejected, ...args);
    assert.match(stdout, args[0] === 'validate' ? /Task validation failed:[\s\S]*title/ : /Warnings:\n {2}~ .*title/, args.join(' '));
    assert.equal(stderr, '', args.join(' '));
    const json = run(rejected, ...args, '--json');
    const { errors, warnings } = JSON.parse(json.stdout);
    assert.match(json.stderr, /title/);
    const expected = [...new Set([...warnings, ...errors])].map(message => `diarie: ${message}`);
    assert.deepEqual(json.stderr.trimEnd().split('\n'), expected, args.join(' '));
  }

  const dangling = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, title: One, status: pending, type: task, deps: [NOPE]}\n' +
      '  - {id: B, title: Two, status: pending, type: task, parent: GONE}\n',
  });
  const { stdout } = run(dangling, 'stats');
  assert.match(stdout, /^total 2 {2}ready 0 {2}blocked 0 {2}stale 0 {2}needs attention 2$/m);
  assert.match(stdout, /Errors:\n {2}- .*NOPE/);
  assert.equal(JSON.parse(run(dangling, 'stats', '--json').stdout).graph.needsAttention, 2);
});

test('a healthy store gets no problem lines', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: A, title: One, status: pending, type: task}\n' });
  assert.equal(run(root, 'ready').stdout, '  a/A  [medium] One\n');
  assert.doesNotMatch(run(root, 'stats').stdout, /attention|Warnings|Errors/);
});

test('a title cannot send control sequences to the terminal', t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, title: "x\\e[31mRED\\e]0;own\\a", status: pending, type: task}\n' +
      '  - {id: B, title: "y\\e[31m", status: pending, type: task, deps: [A]}\n' +
      '  - {id: C, title: "z\\e[31m", status: pending, type: task, deps: ["\\e[31mGONE"]}\n',
  });
  for (const args of [['ready'], ['ready', '--blocked'], ['stats']]) {
    assert.ok(!run(root, ...args).stdout.includes('\u001B'), args.join(' '));
  }
});

test('filtering by status explains a strict refusal outside the selected rows', async t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, title: A, status: pending, type: task, deps: [B, C]}\n' +
      '  - {id: B, title: B, status: pending, type: task}\n' +
      '  - {id: C, title: C, status: deferred, type: task}\n',
  });
  for (const flags of [[], ['--blocked']]) {
    const report = run(root, 'ready', '--strict', ...flags);
    assert.equal(report.status, 2);
    assert.equal(report.stdout.match(/a\/C \(deferred\)/g)?.length, 1, report.stdout);
    assert.match(report.stdout, /a\/A .*blocked by a\/B.*needs attention/);
  }
  const report = run(root, 'ready', '--blocked', '--strict', '--json');
  assert.equal(report.status, 2);
  const blockers = JSON.parse(report.stdout);
  assert.equal(blockers.ready, undefined);
  assert.equal(blockers.graphTaskCount, 3);
  assert.deepEqual(blockers.blocked, computeReady(await loadProject({ root })).blocked);
  const args = ['ready', '--filter', 'completed', '--strict'];
  const json = run(root, ...args, '--json');
  assert.equal(json.status, 2);
  const result = JSON.parse(json.stdout);
  assert.deepEqual(result.tasks, []);
  assert.deepEqual(result.searched, { tasks: 3, items: 0 });
  assert.deepEqual(result.attention, [{ id: 'a/A', reason: 'a/C (deferred)' }]);
  assert.match(run(root, ...args).stdout, /a\/A needs attention: a\/C \(deferred\)/);
});

test('stale claims distinguish an unknown age from a recent update', async t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, type: task, title: Start, status: in_progress, agent: daisy}\n' +
      '  - {id: B, type: task, title: Build, status: in_progress, updated: "2021-02-29"}\n' +
      '  - {id: C, type: task, title: Review, status: in_progress, updated: "2020-02-29"}\n' +
      '  - {id: D, type: task, title: Ship, status: pending}\n',
  });
  const { graph: stats } = computeStats(await loadProject({ root }));
  assert.ok(stats);
  assert.deepEqual(stats.missingDates, ['a/A']);
  assert.deepEqual(stats.malformedDates, ['a/B']);
  assert.deepEqual(stats.stale, ['a/C']);
  for (const flags of [[], ['--stale']]) {
    const { stdout } = run(root, 'stats', ...flags, '--json');
    const parsed = JSON.parse(stdout);
    const result = flags.length ? parsed : parsed.graph;
    assert.deepEqual(result.stale, stats.stale);
    assert.deepEqual(result.missingDates, stats.missingDates);
    assert.deepEqual(result.malformedDates, stats.malformedDates);
    const text = run(root, 'stats', ...flags).stdout;
    assert.match(text, /missing updated dates: a\/A/);
    assert.match(text, /malformed updated dates: a\/B/);
  }
});

test('graph queries show whether they read an empty graph or only checkboxes', async t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n' });
  writeFileSync(join(root, 'ROADMAP.md'), '# Review\n\n- [ ] Parked. Wait for sign-off.\n');
  for (const [command, flag] of /** @type {const} */ ([['ready', '--blocked'], ['stats', '--stale']])) {
    const only = run(root, command, flag, '--only', 'roadmap');
    assert.match(only.stdout, /No task graph/);
    assert.doesNotMatch(only.stdout, /no blocked tasks|\(none\)/);
    assert.match(run(root, command, flag).stdout, /No graph tasks read/);
    for (const checklistOnly of [true, false]) {
      const flags = checklistOnly ? ['--only', 'roadmap'] : [];
      const result = run(root, command, flag, '--json', ...flags);
      assert.equal(result.status, 0, result.stdout);
      const answer = JSON.parse(result.stdout);
      assert.equal(answer.graphTaskCount, checklistOnly ? undefined : 0);
      assert.equal(answer.coverage.length, checklistOnly ? 1 : 2);
      if (flag === '--blocked') {
        assert.match(answer.hint, checklistOnly ? /No task graph/ : /No graph tasks read/);
        assert.deepEqual(answer.blocked, []);
        assert.equal(answer.items, undefined);
        assert.equal(answer.ready, undefined);
      }
    }
  }
  const project = await loadProject({ root });
  const mixed = computeStats(project);
  const checklistOnly = computeStats(await loadProject({ root, only: ['roadmap'] }));
  assert.deepEqual(checklistOnly.checklist, { total: 1, open: 1, checked: 0 });
  assert.equal(checklistOnly.graph, undefined);
  assert.deepEqual(mixed.checklist, checklistOnly.checklist);
  assert.equal(mixed.graph?.total, 0);
  assert.deepEqual(mixed.graph, computeStats(project.tasks));
  for (const flags of [[], ['--only', 'roadmap']]) {
    const output = JSON.parse(run(root, 'stats', '--json', ...flags).stdout);
    assert.deepEqual(output.checklist, mixed.checklist);
    assert.deepEqual(output.graph, flags.length ? undefined : structuredClone(mixed.graph));
    assert.equal(output.total, undefined);
  }
  assert.equal(computeReady(project).graphTaskCount, 0);
});

test('filtering by a graph status explains what a checklist can answer', async t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: A, type: task, title: Review, status: deferred}\n' });
  writeFileSync(join(root, 'ROADMAP.md'), '# Postponed\n\n- [ ] Deferred until spring.\n');
  const project = await loadProject({ root });
  assert.equal(filterProject(project, 'pending').items.length, 1);
  assert.equal(filterProject(project, 'pending').hint, undefined);
  for (const status of /** @type {const} */ (['deferred', 'failed', 'cancelled', 'in_progress'])) {
    const result = filterProject(project, status);
    assert.deepEqual(result.items, []);
    assert.equal(result.tasks.length, status === 'deferred' ? 1 : 0);
    assert.ok(result.hint);
    assert.match(result.hint, /Checklists.*pending.*completed/);
    if (status === 'deferred') {
      const args = ['ready', '--filter', status, '--strict'];
      const json = run(root, ...args, '--json');
      assert.equal(json.status, 0);
      assert.deepEqual(JSON.parse(json.stdout), result);
      assert.ok(run(root, ...args).stdout.includes(result.hint));
    }
  }
  const graph = await loadProject({ root, only: ['diarium'] });
  assert.equal(filterProject(graph, 'deferred').hint, undefined);
});

test('asking for blocked work cannot silently become a status search', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: A, type: task, title: Ready, status: pending}\n' });
  const result = run(root, 'ready', '--filter', 'pending', '--blocked', '--json');
  assert.equal(result.status, 1, result.stdout);
  assert.equal(JSON.parse(result.stdout).code, 'EUSAGE');
  assert.match(JSON.parse(result.stdout).error, /--blocked.*--filter/);
});

test('one blocker does not explain an empty queue when another pending task needs a decision', t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: A, type: task, title: Prepare, status: in_progress}\n' +
      '  - {id: B, type: task, title: Ship, status: pending, deps: [A]}\n' +
      '  - {id: C, type: task, title: Review, status: pending, labels: [epic]}\n',
  });
  const result = run(root, 'ready', '--json', '--strict');
  assert.equal(result.status, 2, result.stdout);
  const { blocked, hint, needsAttention } = JSON.parse(result.stdout);
  assert.equal(blocked[0].id, 'a/B');
  assert.equal(needsAttention[0].id, 'a/C');
  assert.match(hint, /blockers/);
  assert.doesNotMatch(hint, /All pending/);
  assert.ok(run(root, 'ready').stdout.includes(hint));
});
