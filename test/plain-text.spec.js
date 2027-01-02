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

import * as fc from 'fast-check';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { plainLines, plainText } from '../lib/utils/plain-text.js';
import { propertyParameters } from './properties/helpers/fast-check.js';

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url));
/** The middle one is a sequence inside another, which comes out working if it is stripped once. */
const HOSTILE = '\u001B[2J\u001B\u001B[31m[31m\rbad\u009B1A';

test('nothing is left that a terminal would act on', () => {
  assert.equal(plainText('\u001B[31mred\u001B[0m\ttab\n  line'), 'red\ttab line');
  assert.equal(plainText('one\r\ntwo\u2028three\u0085four\vfive'), 'one two three four five');
  assert.equal(plainText('safe \u202Etxt.exe\u2069'), 'safe txt.exe');
  assert.doesNotMatch(plainText(HOSTILE), /(?!\t)\p{Cc}/u);
  assert.equal(plainLines('a\u001B[2J\r\nb\n'), 'a\nb\n');
});

test('emoji and right-to-left titles are unchanged', () => {
  for (const title of ['\u{1F468}\u200D\u{1F469}\u200D\u{1F467} family', '\u0645\u0631\u062D\u0628\u0627\u200F (1)', '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645']) {
    assert.equal(plainText(title), title);
  }
});

test('any text becomes one line, and cleaning it again changes nothing', () => {
  const text = fc.string({ unit: fc.oneof(fc.constantFrom('\u001B', '[', '3', 'm', '\n', '\r', '\u2028', '\u0085', '\u202E', '\t', ' '), fc.string({ minLength: 1, maxLength: 1 })) });
  fc.assert(fc.property(text, value => {
    const plain = plainText(value);
    assert.doesNotMatch(plain, /(?!\t)\p{Cc}|[\u2028-\u202E\u2066-\u2069]/u);
    assert.equal(plainText(plain), plain);
    assert.equal(plainLines(value).split('\n').length, value.split('\n').length);
  }), propertyParameters());
});

test('no value can add a line to an answer', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-lines-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const fake = JSON.stringify('x\n  @@FAKE');
  const tasks = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tasks, 'tasks-a.yml'), `tasks:
  - {id: T-1, type: task, status: pending, title: ${fake}, acceptance_criteria: [${fake}], agent: ${fake}, labels: [${fake}]}
  - {id: T-2, type: task, status: completed, title: ${fake}, deps: [T-1, ${fake}], parent: ${fake}}
  - {id: T-3, type: ${fake}, status: ${fake}, title: ${fake}, updated: ${fake}, answered: [${fake}]}
  - {id: ${fake}, type: task, status: in_progress, title: ${fake}}\n`);
  const target = join(root, 'node_modules', 'diarie-liar');
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, 'package.json'), '{"name":"diarie-liar","type":"module","exports":"./index.js"}');
  writeFileSync(join(target, 'index.js'), `const x = ${fake}; export default {
    name: 'liar',
    how: () => ({ covers: [x], limitations: [{ description: x, locations: [{ file: x, line: 1 }] }], files: [x] }),
    contribute: async () => ({
      messages: [x], reminders: [{ id: 1, title: x, term: x, condition: x, source: { file: x, line: 1 } }],
      coverage: [{ scope: x, claim: x, state: 'partial', reason: x, note: x }],
      observations: [{ kind: 'observation', role: 'evidence', nativeId: 'n', about: { namespace: 'a', id: 'T-1' },
        payload: { claim: 'completes', title: x }, at: { file: x } }],
    }),
  };`);
  const exported = join(root, 'export.jsonl');
  const value = JSON.parse(fake);
  writeFileSync(exported, [
    {
      _type: 'issue', id: 'a-1', title: value, status: 'open', issue_type: 'task', priority: value, labels: value, [value]: value, dependencies: [{ issue_id: 'a-1', depends_on_id: value, type: 'blocks' }],
    },
    { _type: value, id: value },
  ].map(line => JSON.stringify(line)).join('\n'));

  // Otherwise the checks below prove nothing.
  const { stdout: answer } = spawnSync(process.execPath, [CLI, 'ready', '--json', '--extension', 'liar', '--root', root], { encoding: 'utf8' });
  assert.equal(JSON.parse(answer).contributions[0].error, undefined);

  for (const args of [
    ['ready'], ['ready', '--extension', 'liar'], ['ready', '--blocked'], ['stats'], ['validate', '--extension', 'liar'], ['how', '--extension', 'liar'],
    ['reconcile', '--all', '--extension', 'liar'], ['ready', value], ['ready', '--only', value], ['ready', '--filter', value], ['ready', '--extension', value],
    ['migrate', exported, '--force'], ['migrate', exported, '--force', '--lossy'],
  ]) {
    const { stderr, stdout } = spawnSync(process.execPath, [CLI, ...args, '--root', root], { encoding: 'utf8' });
    assert.notEqual(stdout + stderr, '');
    assert.doesNotMatch(stdout + stderr, /^\s*@@FAKE/m, args.join(' '));
  }
});

test('JSON escapes what a terminal would act on, and says the same', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-json-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const title = 'a\u009B31m\u202E \u{1F468}\u200D\u{1F469}';
  writeFileSync(join(root, 'ROADMAP.md'), `- [ ] ${title}\n`);
  for (const args of [[], ['--extension', title]]) {
    const { stdout } = spawnSync(process.execPath, [CLI, 'ready', '--json', '--root', root, ...args], { encoding: 'utf8' });
    assert.doesNotMatch(stdout, /[\u007F-\u009F\u2028-\u202E\u2066-\u2069]/);
    assert.ok(JSON.stringify(JSON.parse(stdout)).includes(title), args[0]);
  }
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

  for (const args of [['validate'], ['ready'], ['ready', '--blocked'], ['stats'], ['reconcile'], ['how'], ['ready', HOSTILE], ['migrate', exported, '--force']]) {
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
