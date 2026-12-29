/**
 * What a project says reaches the terminal as text only, on both streams, and JSON as it was.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { plainText } from '../lib/utils/plain-text.js';

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url));
/** The middle one is a sequence inside another, which comes out working if it is stripped once. */
const HOSTILE = '\u001B[2J\u001B\u001B[31m[31m\rbad\u009B1A';

test('nothing is left that a terminal would act on', () => {
  assert.equal(plainText('\u001B[31mred\u001B[0m\ttab\nline'), 'red\ttab\nline');
  assert.doesNotMatch(plainText(HOSTILE), /(?![\n\t])\p{Cc}/u);
});

test('no command lets a project write control characters to the terminal', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-plain-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const tasks = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tasks, 'tasks-a.yml'), `tasks:\n  - {id: T-1, type: task, status: ${JSON.stringify(HOSTILE)}, title: ${JSON.stringify(HOSTILE)}}\n`);
  const config = join(root, 'diarie.config.json');
  const exported = join(root, 'export.jsonl');
  writeFileSync(exported, JSON.stringify({
    id: 'a-1',
    title: 'x',
    status: 'open',
    issue_type: 'task',
    priority: HOSTILE,
    dependencies: [{ issue_id: 'a-1', depends_on_id: HOSTILE, type: 'blocks' }],
  }) + '\n');

  for (const args of [['validate'], ['ready'], ['ready', '--blocked'], ['stats'], ['reconcile'], ['how'], ['ready', '--source', HOSTILE], ['migrate', exported, '--force']]) {
    const { stderr, stdout } = spawnSync(process.execPath, [CLI, ...args, '--root', root], { encoding: 'utf8' });
    assert.notEqual(stdout + stderr, '');
    assert.doesNotMatch(stdout + stderr, /(?![\n\t])\p{Cc}/u, args[0]);
  }
  writeFileSync(join(tasks, 'tasks-a.yml'), `tasks:\n  - {id: T-1, type: task, status: pending, title: ${JSON.stringify(HOSTILE)}, acceptance_criteria: [x]}\n`);
  const { stdout } = spawnSync(process.execPath, [CLI, 'ready', '--json', '--root', root], { encoding: 'utf8' });
  assert.equal(JSON.parse(stdout).ready[0]?.title, HOSTILE);

  writeFileSync(config, JSON.stringify({ extensions: [HOSTILE] }));
  const { status, stderr } = spawnSync(process.execPath, [CLI, 'ready', '--root', root], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.doesNotMatch(stderr, /(?![\n\t])\p{Cc}/u);
});
