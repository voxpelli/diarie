/**
 * `diarie reconcile`, through the real CLI and a real Git history.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';

/** @import { TestContext } from 'node:test' */

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url));
const FILE = join(TRACKER_DIRS[0], 'tasks', 'tasks-a.yml');

/**
 * @param {string[]} args
 * @returns {string}
 */
function git (...args) {
  const { status, stderr, stdout } = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_DATE: '2026-05-05T12:00:00Z', GIT_COMMITTER_DATE: '2026-05-05T12:00:00Z' },
  });
  assert.equal(status, 0, stderr);
  return stdout;
}

/**
 * @param {TestContext} t
 * @param {string[]} rows
 * @param {string} [message]
 * @returns {string}
 */
function project (t, rows, message = 'feat: \u001B[31mdone\n\nCloses T-1') {
  const root = mkdtempSync(join(tmpdir(), 'diarie-reconcile-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, TRACKER_DIRS[0], 'tasks'), { recursive: true });
  writeFileSync(join(root, FILE), `tasks:\n${rows.map(row => `  - {title: One, type: task, acceptance_criteria: [works], ${row}}\n`).join('')}`);
  git('init', '--quiet', root);
  git('-C', root, 'add', '.');
  git('-C', root, 'commit', '--quiet', '-m', message);
  return root;
}

/**
 * @param {string} root
 * @param {string[]} args
 * @returns {{code:number|null,out:string}}
 */
function run (root, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [CLI, 'reconcile', '--root', root, ...args], { encoding: 'utf8' });
  return { code: status, out: stdout };
}

test('an open task that a commit says is done comes with both edits, and nothing is written', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const before = readFileSync(join(root, FILE), 'utf8');
  const { code, out } = run(root, '--extension', 'git');
  assert.equal(code, 0, 'a commit message is a claim, not a verdict');
  const lines = out.split('\n');
  assert.equal(lines[0], 'Disagrees (1)');
  assert.equal(lines[1], '  a/T-1 is pending');
  assert.match(lines[2] ?? '', /^ {4}but git [\da-f]{10} \(2026-05-05\) says it is done: feat: done$/);
  assert.equal(lines[3], `    If it is done:    ${FILE}, T-1, status: completed`);
  assert.match(lines[4] ?? '', /T-1, answered: \['[\da-f]{10} <what is left>'\]$/);
  assert.equal(lines[6], 'Compared with: git');
  assert.equal(run(root, '--extension', 'git', '--strict').code, 2);
  assert.equal(readFileSync(join(root, FILE), 'utf8'), before);
  assert.equal(git('-C', root, 'status', '--porcelain'), '');
});

test('the edit it suggests settles the claim', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const answer = /(answered: .*)$/m.exec(run(root, '--extension', 'git').out)?.[1];
  const file = join(root, FILE);
  const text = readFileSync(file, 'utf8');

  writeFileSync(file, text.replace('id: T-1', `id: T-1, ${answer?.replace('<what is left>', 'one part')}`));
  const settled = run(root, '--extension', 'git', '--strict');
  assert.equal(settled.code, 0, settled.out);
  assert.match(settled.out, /^Nothing disagrees\. Compared with: git\nAnswered in the task: 1\. Show with --all\.$/m);
  assert.match(run(root, '--extension', 'git', '--all').out, /^Answered in the task \(1\)\n {2}a\/T-1 is still pending\n {4}git .* says it is done: feat: done$/m);
  const json = JSON.parse(run(root, '--extension', 'git', '--json').out);
  assert.deepEqual([json.disagreements, json.settled.length], [[], 1]);

  writeFileSync(file, text.replace('pending', 'completed'));
  assert.deepEqual(JSON.parse(run(root, '--extension', 'git', '--json').out).settled, []);
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
});

test('an answer that a squash or a rebase has cut loose is shown, with what to change', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const file = join(root, FILE);
  const text = readFileSync(file, 'utf8');
  const name = git('-C', root, 'rev-parse', '--short=10', 'HEAD').trim();
  writeFileSync(file, text.replace('id: T-1', `id: T-1, answered: ['${name} one part']`));
  assert.equal(JSON.parse(run(root, '--extension', 'git', '--json').out).settled.length, 1);

  git('-C', root, 'commit', '--quiet', '--amend', '--allow-empty', '-m', 'feat: squashed\n\nCloses T-1');
  const { out } = run(root, '--extension', 'git');
  assert.match(out, new RegExp(`It answers something that was not found\\..*: ${name} one part$`, 'm'));
  const renamed = /answered: change (\S+) to (\S+)$/m.exec(out);
  assert.equal(renamed?.[1], name);
  assert.deepEqual(JSON.parse(run(root, '--extension', 'git', '--json').out).disagreements[0].unmatched, [`${name} one part`]);

  writeFileSync(file, readFileSync(file, 'utf8').replace(name, renamed?.[2] ?? ''));
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
});

test('what an extension has to say is passed on', t => {
  const root = project(t, ['id: T-1, status: pending'], 'Closes T-1');
  writeFileSync(join(root, FILE.replace('tasks-a', 'tasks-b')), 'tasks:\n  - {title: Two, type: task, id: T-1, status: pending}\n');
  const { out } = run(root, '--extension', 'git');
  assert.match(out, /^Commit [\da-f]{10} says it completes T-1, which could be a\/T-1 or b\/T-1$/m);
  assert.equal(JSON.parse(run(root, '--extension', 'git', '--json').out).messages.length, 1);
});

test('a completed task that depends on an open one needs no extension to be found', t => {
  const root = project(t, [
    'id: T-1, status: completed, deps: [T-2, T-3, T-4, T-5]', 'id: T-2, status: pending', 'id: T-3, status: in_progress',
    'id: T-4, status: completed', 'id: T-5, status: cancelled',
  ]);
  const { disagreements } = JSON.parse(run(root, '--json').out);
  assert.deepEqual(disagreements, [{
    id: 'a/T-1',
    status: 'completed',
    kind: 'closed-early',
    waitsFor: [{ id: 'a/T-2', status: 'pending' }, { id: 'a/T-3', status: 'in_progress' }],
    openChildren: [],
    at: { file: FILE },
  }]);
  assert.match(run(root).out, /T-1, status: pending\n.*T-1, deps: remove a\/T-2, a\/T-3$/m);
});

test('so does a completed task with an open one inside it', t => {
  const root = project(t, ['id: T-1, status: completed', 'id: T-2, status: pending, parent: T-1', 'id: T-3, status: completed, parent: T-1']);
  assert.deepEqual(JSON.parse(run(root, '--json').out).disagreements[0].openChildren, [{ id: 'a/T-2', status: 'pending' }]);
  const { out } = run(root);
  assert.match(out, /^ {4}but contains a\/T-2, which is pending\n {4}If it is not done: .*\n\n/m);
  assert.doesNotMatch(out, /did not need them/);
});

test('having compared nothing is never called agreement', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const { code, out } = run(root);
  assert.equal(code, 0);
  assert.match(out, /^Compared with nothing/);
  assert.doesNotMatch(out, /Nothing disagrees/);
  assert.equal(run(root, '--strict').code, 2);
});

test('partial evidence is said, and is not enough for --strict', t => {
  const root = project(t, ['id: T-1, status: pending'], 'first');
  git('-C', root, 'commit', '--quiet', '--allow-empty', '-m', 'second');
  const shallow = join(root, 'shallow');
  git('clone', '--quiet', '--depth=1', `file://${root}`, shallow);
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
  const { code, out } = run(shallow, '--extension', 'git', '--strict');
  assert.equal(code, 2);
  assert.match(out, /^Nothing disagrees.*\nIncomplete \(partial\)/m);
});

test('an extension that fails is an error, beside what core could still find', t => {
  const root = project(t, ['id: T-1, status: completed, deps: [T-2]', 'id: T-2, status: pending']);
  rmSync(join(root, '.git'), { force: true, recursive: true });
  const { code, out } = run(root, '--extension', 'git');
  assert.equal(code, 1);
  assert.match(out, /^Disagrees \(1\)$/m);
  assert.match(out, /^git unavailable — /m);
});
