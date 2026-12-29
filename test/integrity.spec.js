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
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { lintProject, loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';
import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { computeReady } from '../lib/project-compute.js';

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
 * @returns {{status:number|null,stdout:string}}
 */
function run (root, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' });
  return { status, stdout };
}

test('a task whose parent does not exist needs attention and is never ready', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks:\n  - {id: T-1, title: Child, status: pending, type: task, parent: TYPO}\n' });
  const result = JSON.parse(run(root, 'ready', '--json').stdout);
  assert.deepEqual(result.ready, []);
  assert.match(result.needsAttention[0].reason, /parent a\/TYPO \(missing\)/);
  assert.match(run(root, 'ready').stdout, /needs attention: parent a\/TYPO/);
  assert.equal(JSON.parse(run(root, 'stats', '--json').stdout).ready, 0);
});

test('duplicate rows are counted, listed, and keep blocking what depends on them', t => {
  const root = store(t, {
    'tasks/tasks-a.yml': 'tasks:\n' +
      '  - {id: P, title: Parent, status: pending, type: task}\n' +
      '  - {id: A, title: One, status: pending, type: task, parent: P}\n' +
      '  - {id: A, title: Two, status: in_progress, type: task, updated: "2020-01-01"}\n',
  });
  const stats = JSON.parse(run(root, 'stats', '--json').stdout);
  assert.equal(stats.total, 3);
  assert.match(stats.errors.join('\n'), /duplicate id/);
  const stale = JSON.parse(run(root, 'stats', '--stale', '--json').stdout);
  assert.deepEqual(stale.stale, ['a/A']);
  assert.match(stale.errors.join('\n'), /duplicate id/);
  assert.deepEqual(JSON.parse(run(root, 'ready', '--json').stdout).ready, [], 'the parent still has an open child');
  assert.match(run(root, 'ready').stdout, /needs attention: duplicate id/);
  assert.equal(JSON.parse(run(root, 'ready', '--filter', 'pending', '--json').stdout).length, 2);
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
    const options = { root: tmpdir(), sources: [...sources], extensions: [] };
    const project = await loadProject(options);
    assert.match(project.validation.errors.join('\n'), expected);
    const report = await lintProject(options);
    assert.match(report.errors.join('\n'), expected);
  }
});

test('an epic declaration is a container without also needing the label', async () => {
  const project = await loadProject({ root: tmpdir(), sources: [source('one', [declare('E', 'epic')])], extensions: [] });
  assert.deepEqual(computeReady(project).ready, []);
});

test('a contribution can say it is partial, and strict listens', async t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n' });
  const { doTheWork } = await import('../lib/commands/ready.js');
  const extension = {
    name: 'capped',
    contribute: async () => ({
      due: [],
      coverage: [{ scope: 'ledger', claim: 'all', state: /** @type {const} */ ('partial'), reason: 'capped' }],
    }),
  };
  const project = await loadProject({ root, extensions: [extension] });
  assert.equal(project.contributions[0]?.coverage?.[0]?.state, 'partial');
  const { contributionLines } = await import('../lib/source-links.js');
  assert.match(contributionLines(root, project.contributions).join('\n'), /Incomplete \(partial\) — ledger: capped/);
  const work = await doTheWork({ root, extensions: /** @type {string[]} */ (/** @type {unknown} */ ([extension])), filter: undefined });
  assert.equal(work.unsound, true);
});

test('a missing diarie-liggare names the package to install', t => {
  const root = store(t, { 'tasks/tasks-a.yml': 'tasks: []\n' });
  // The workspace always links the package, so refuse to resolve it.
  const hook = `data:text/javascript,${encodeURIComponent(`
    import { registerHooks } from 'node:module';
    registerHooks({ resolve (specifier, context, next) {
      if (specifier !== 'diarie-liggare') return next(specifier, context);
      throw Object.assign(new Error("Cannot find package 'diarie-liggare'"), { code: 'ERR_MODULE_NOT_FOUND' });
    } });
  `)}`;
  for (const [args, status] of /** @type {const} */ ([
    [['ready', '--json'], 0],
    [['ready', '--json', '--extension', 'liggare'], 1],
    [['ready', '--json', '--source', 'liggare'], 1],
  ])) {
    const result = spawnSync(process.execPath, ['--import', hook, cli, ...args, '--root', root], { encoding: 'utf8' });
    assert.equal(result.status, status, result.stdout + result.stderr);
    if (status === 0) continue;
    const { code, error } = JSON.parse(result.stdout);
    assert.equal(code, 'ECONFIG');
    assert.match(error, /npm install --save-dev diarie-liggare/);
  }
});
