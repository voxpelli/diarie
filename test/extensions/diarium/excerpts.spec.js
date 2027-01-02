import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import {
  filterProject, lintProject, loadProject, reconcileProject,
} from 'diarie';
import { TRACKER_DIRS } from '../../../lib/extensions/diarium/schema.js';

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));

test('one marked line per YAML failure, in file coordinates even under frontmatter', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-mark-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const store = TRACKER_DIRS[1];
  const tasks = join(store, 'tasks', 'tasks-b.yml');
  const decision = join(store, 'decisions', 'one.md');
  mkdirSync(join(root, store, 'tasks'), { recursive: true });
  mkdirSync(join(root, store, 'decisions'), { recursive: true });
  writeFileSync(join(root, tasks), 'tasks:\n  - id: B\n\ttitle: Broken\n    status: pending\n');
  writeFileSync(join(root, decision), '---\r\ntitle: Adjacent\r\n\ttype: decision\r\n---\r\nPrivate body\r\n');
  writeFileSync(join(root, store, 'tasks', 'tasks-a.yml'), 'tasks:\n  - {id: A, type: task, title: Confirm, status: pending}\n');

  const expected = [
    { file: tasks, line: 3, column: 1, text: '\ttitle: Broken' },
    { file: decision, line: 3, column: 1, text: '\ttype: decision' },
  ];
  const project = await loadProject({ root });
  assert.equal(project.tasks[0]?.title, 'Confirm');
  assert.deepEqual(project.validation.excerpts, expected);
  assert.deepEqual(filterProject(project, 'completed').excerpts, expected);
  assert.deepEqual(reconcileProject(project).excerpts, expected);
  const lint = await lintProject({ root });
  assert.deepEqual(lint.excerpts, expected);
  assert.equal(lint.errors.length, 2);
  assert.ok(lint.errors.every(message => !message.includes('\n')));

  for (const args of [['ready', '--filter', 'completed', '--strict'], ['validate'], ['stats', '--stale'], ['reconcile', '--strict']]) {
    const answer = spawnSync(process.execPath, [cli, ...args, '--json', '--root', root], { encoding: 'utf8' });
    assert.equal(answer.status, args[0] === 'stats' ? 0 : 2, answer.stdout);
    assert.deepEqual(JSON.parse(answer.stdout).excerpts, expected);
    assert.doesNotMatch(answer.stdout, /Adjacent|Private body/);
  }
  const text = spawnSync(process.execPath, [cli, 'validate', '--root', root], { encoding: 'utf8' });
  assert.match(text.stdout, /one\.md:3:1\n +\| →type: decision\n +\| \^/);
  assert.doesNotMatch(text.stdout, /Adjacent|Private body/);
});

test('a document stream without a YAML mark has no invented source point', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-no-mark-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tasks-main.yml'), 'tasks: []\n---\ntasks: []\n');
  const lint = await lintProject({ root });
  assert.match(lint.errors[0] ?? '', /expected a single document/);
  assert.equal(lint.excerpts, undefined);
});

test('a long line keeps its source column and only the text around the error', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-long-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const dir = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(dir, { recursive: true });
  // Both ends of the default window fall in the middle of a surrogate pair.
  const start = 'title: ' + '😃'.repeat(2048) + 'x';
  const line = start + ': x' + '😃'.repeat(64);
  writeFileSync(join(dir, 'tasks-main.yml'), line + '\n');
  const { excerpts } = await lintProject({ root });
  const [excerpt] = excerpts ?? [];
  assert.ok(excerpt?.startColumn);
  assert.equal(excerpt.column, start.length + 1);
  assert.ok(excerpt.text.length < 120);
  assert.ok(excerpt.text.isWellFormed());
  assert.equal(excerpt.text, line.slice(excerpt.startColumn - 1, excerpt.startColumn - 1 + excerpt.text.length));
  assert.equal(excerpt.text[excerpt.column - excerpt.startColumn], ':');
});
