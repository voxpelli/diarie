/**
 * Which extensions and files a run uses, given its flags and the project's config.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';

import { howProject, lintProject, loadProject } from 'diarie';

import { LEGACY_TRACKER_DIRS, TRACKER_DIRS } from '../../lib/extensions/diarium/schema.js';

/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../../cli.js', import.meta.url));
const { DIARIUM_ROOT: _root, TASKS_ROOT: _tasks, ...env } = process.env;
const COMMANDS = ['how', 'ready', 'reconcile', 'stats', 'validate'];

/**
 * A repository with a store, a roadmap, one more plan, and an extension that has both a task and
 * something to say.
 *
 * @param {TestContext} t
 * @param {unknown} [config]
 * @returns {string}
 */
function project (t, config) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'diarie-selection-')));
  t.after(() => rmSync(base, { force: true, recursive: true }));
  const root = join(base, 'project');
  for (const dir of ['.git', 'docs', join(TRACKER_DIRS[0], 'tasks'), join('node_modules', 'diarie-both')]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(base, 'outside.md'), '- [ ] Outside\n');
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Roadmap\n');
  writeFileSync(join(root, 'docs', 'plan.md'), '- [ ] Plan\n');
  writeFileSync(join(root, TRACKER_DIRS[0], 'tasks', 'tasks-a.yml'), 'tasks:\n  - {id: T-1, title: Store, status: pending, type: task}\n');
  const both = join(root, 'node_modules', 'diarie-both');
  writeFileSync(join(both, 'package.json'), '{"name":"diarie-both","type":"module","exports":"./index.js"}');
  writeFileSync(join(both, 'index.js'), `export default {
    name: 'both',
    readSnapshot: async ({ root }) => ({
      protocol: 1, provider: 'both', scope: 'both', diagnostics: [],
      coverage: [{ scope: 'both', claim: 'all', state: 'complete' }],
      facts: [{ kind: 'declaration', entity: 'task', key: { namespace: 'both', id: 'B' }, payload: { title: 'Both', status: 'pending', type: 'task' }, at: { url: 'https://example.com/B' } }],
    }),
    contribute: async ({ tasks }) => ({ messages: ['told of ' + tasks.length] }),
  };`);
  if (config !== undefined) writeFileSync(join(root, 'diarie.config.json'), JSON.stringify(config));
  return root;
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {{code?:string,error?:string,messages:string[],status:number|null,titles:string[]}}
 */
function ready (cwd, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [cli, 'ready', '--json', ...args], { cwd, encoding: 'utf8', env });
  const { code, contributions = [], error, items = [], ready: tasks = [] } = JSON.parse(stdout);
  return {
    ...(code && { code, error }),
    messages: contributions.flatMap((/** @type {{messages?:string[]}} */ entry) => entry.messages ?? []),
    status,
    titles: [...tasks, ...items].map(({ title }) => title),
  };
}

test('each way to choose reads what it says', t => {
  const root = project(t);
  for (const [args, titles, messages] of /** @type {const} */ ([
    [[], ['Store', 'Roadmap'], []],
    [['--extension', 'both'], ['Store', 'Both', 'Roadmap'], ['told of 2']],
    [['--only', 'both'], ['Both'], ['told of 1']],
    [['--only', 'both', '--only', 'roadmap'], ['Both', 'Roadmap'], ['told of 1']],
    [['docs/plan.md'], ['Plan'], []],
    [['docs/plan.md', 'ROADMAP.md'], ['Plan', 'Roadmap'], []],
    [['docs/plan.md', '--extension', 'both'], ['Both', 'Plan'], ['told of 1']],
    [['--no-extensions'], ['Store', 'Roadmap'], []],
  ])) {
    assert.deepEqual(ready(root, ...args), { messages, status: 0, titles }, args.join(' '));
  }
});

test('the config adds to what Diarie reads by itself, and a flag adds to the config', async t => {
  const root = project(t, { extensions: [['roadmap', { files: ['ROADMAP.md', 'docs/plan.md'] }]] });
  assert.deepEqual(ready(root).titles, ['Store', 'Roadmap', 'Plan']);
  assert.deepEqual(ready(root, '--extension', 'both').titles, ['Store', 'Both', 'Roadmap', 'Plan']);
  assert.deepEqual(ready(root, '--only', 'roadmap').titles, ['Roadmap', 'Plan'], 'with its settings');
  assert.deepEqual(ready(root, '--no-extensions').titles, ['Store', 'Roadmap']);
  assert.deepEqual(ready(root, 'docs/plan.md').titles, ['Plan']);

  const { items } = await loadProject({ root, extensions: [['roadmap', { files: ['docs/plan.md'] }]] });
  assert.deepEqual(items.map(({ title }) => title), ['Plan'], 'a caller\'s own settings win');
  const { extensions } = await howProject({ root });
  assert.deepEqual(extensions.map(({ name, provides }) => [name, provides]), [['diarium', ['tasks']], ['roadmap', ['tasks']]]);
});

test('every command refuses what cannot be combined', t => {
  const root = project(t);
  for (const command of COMMANDS) {
    for (const args of [
      ['--only', 'both', '--extension', 'hello-world'], ['--only', 'both', '--no-extensions'], ['--only', 'both', 'ROADMAP.md'],
      ['--extension', 'both', '--no-extensions'], ['--extension', 'roadmap', 'ROADMAP.md'], ['ROADMAP.md', './ROADMAP.md'],
    ]) {
      const { status, stdout } = spawnSync(process.execPath, [cli, command, '--json', ...args], { cwd: root, encoding: 'utf8', env });
      assert.deepEqual([status, JSON.parse(stdout).code], [1, 'EUSAGE'], `${command} ${args.join(' ')}`);
    }
    const removed = spawnSync(process.execPath, [cli, command, '--source', 'ROADMAP.md'], { cwd: root, encoding: 'utf8', env });
    assert.equal(removed.status, 1);
  }
  assert.match(ready(root, '--only', 'hello-world').error ?? '', /Nothing in --only has tasks to read: hello-world$/);
});

test('settings that nothing would read are an error', t => {
  for (const [extensions, expected] of /** @type {const} */ ([
    [[['hello-world', {}]], /"hello-world" takes no settings/],
    [[['both', { a: 1 }]], /"both" takes no settings/],
    [[['roadmap', { file: 'ROADMAP.md' }]], /^Invalid settings for the extension "roadmap":\n.*Unrecognized key: "file"/],
    [[['roadmap', { files: [] }]], /files/],
    [[['roadmap', { files: ['gone.md'] }]], /gone\.md/],
    [['roadmap', 'roadmap'], /Repeated extension "roadmap"/],
    [[['roadmap']], /extensions/],
    [[['roadmap', {}, {}]], /extensions/],
  ])) {
    const root = project(t, { extensions });
    // Named in a flag as well, since this Diarie is not installed in the project.
    const { code, error } = ready(root, '--extension', 'both');
    assert.match(code ?? '', /^(ECONFIG|ENOSOURCE)$/, JSON.stringify(extensions));
    assert.match(error ?? '', expected);
  }
});

test('the config of a clone cannot reach a file outside it, and a caller can', { skip: process.platform === 'win32' }, t => {
  const root = project(t);
  symlinkSync(join(root, '..', 'outside.md'), join(root, 'docs', 'link.md'));
  for (const file of ['../outside.md', join(root, '..', 'outside.md'), 'docs/link.md']) {
    writeFileSync(join(root, 'diarie.config.json'), JSON.stringify({ extensions: [['roadmap', { files: [file] }]] }));
    const { code, error, titles } = ready(root);
    assert.deepEqual([code, titles], ['ECONFIG', []], file);
    assert.match(error ?? '', /outside the project/);
    assert.deepEqual(ready(root, file).titles, ['Outside']);
  }
});

test('a Markdown-only read keeps the project root without choosing between two stores', async t => {
  const root = project(t);
  mkdirSync(join(root, TRACKER_DIRS[1]));
  const cwd = join(root, 'docs');
  writeFileSync(join(cwd, 'ROADMAP.md'), '- [ ] Package\n');
  assert.equal(ready(cwd).code, 'ETWOSTORES');
  assert.deepEqual(ready(cwd, '--only', 'roadmap').titles, ['Roadmap']);
  const only = { root, only: ['roadmap'] };
  const description = await howProject(only);
  const report = await lintProject(only);
  assert.deepEqual(description.extensions[0]?.guidance?.files, ['ROADMAP.md']);
  assert.deepEqual(report.errors, []);
  await assert.rejects(loadProject({ root, only: ['diarium'] }), { code: 'ETWOSTORES' });
});

test('a dangling store link stops discovery unless only the roadmap is selected', { skip: process.platform === 'win32' }, t => {
  for (const name of TRACKER_DIRS) {
    const root = project(t);
    rmSync(join(root, TRACKER_DIRS[0]), { recursive: true });
    symlinkSync('missing-store', join(root, name));
    const result = ready(root, '--strict');
    assert.equal(result.status, 1);
    assert.equal(result.code, 'EREAD');
    assert.ok(result.error?.includes(join(root, name)));
    assert.deepEqual(ready(root, '--only', 'roadmap').titles, ['Roadmap']);
  }
});

test('a required store is resolved before validating the ready filter', t => {
  const root = join(project(t), 'docs');
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Local\n');
  for (const args of [['--only', 'diarium'], ['--extension', 'diarium'], ['plan.md', '--extension', 'diarium']]) {
    const result = ready(root, '--root', root, ...args, '--filter', 'bogus');
    assert.equal(result.status, 1);
    assert.equal(result.code, 'ENOSTORE', args.join(' '));
  }
  assert.equal(ready(root, '--root', root, '--filter', 'bogus').code, 'EUSAGE');
});

test('a retired store does not block a selected roadmap', async t => {
  const root = join(project(t), 'docs');
  mkdirSync(join(root, LEGACY_TRACKER_DIRS[0]));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Local\n');
  await assert.rejects(loadProject({ root }), { code: 'ENOSTORE' });
  assert.deepEqual(ready(root, '--only', 'roadmap').titles, ['Local']);
  const selected = await loadProject({ root, only: ['roadmap'] });
  assert.deepEqual(selected.items.map(item => item.title), ['Local']);
});

test('a config marks a project, but not from outside the repository', t => {
  const root = project(t);
  const sub = join(root, 'packages', 'sub');
  const src = join(sub, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(join(sub, 'plan.md'), '- [ ] Sub\n');
  writeFileSync(join(sub, 'diarie.config.json'), '{"extensions":[["roadmap",{"files":["plan.md"]}]]}');
  assert.deepEqual(ready(src).titles, ['Sub'], 'it is nearer than the store');
  mkdirSync(join(src, '.git'));
  assert.equal(ready(src).code, 'ENOSTORE');
  assert.deepEqual(ready(src, '--root', root).titles, ['Store', 'Roadmap']);
});

test('a file is found from the root, and a word is taken for an extension', t => {
  const root = project(t);
  const docs = join(root, 'docs');
  assert.deepEqual(ready(docs, 'plan.md').titles, ['Plan']);
  assert.deepEqual(ready(docs, relative(docs, join(root, 'ROADMAP.md'))).titles, ['Roadmap']);
  assert.deepEqual(ready(docs, '--root', root, 'docs/plan.md').titles, ['Plan']);
  assert.match(ready(root, 'github').error ?? '', /^There is no file github\. To use the extension, write --extension github or --only github$/);
  assert.equal(ready(root, 'gone.md').code, 'ENOSOURCE');
  writeFileSync(join(root, 'github'), '- [ ] A file after all\n');
  assert.deepEqual(ready(root, 'github').titles, ['A file after all']);
});

test('an extension with tasks that cannot be read stops the run, and says how to go on', async t => {
  const root = project(t);
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  const offline = { name: 'offline', readSnapshot: async () => { await fetch('https://example.com'); throw new Error('never'); } };
  for (const read of [loadProject, lintProject]) {
    await assert.rejects(read({ root, extensions: [offline] }), {
      code: 'EREAD', message: /^Cannot read the tasks of "offline": .*fetch failed.* name the extensions to use with --only$/s,
    });
  }
});

test('the reason behind a failure is told, and only once', async t => {
  const root = project(t);
  const refused = Object.assign(new AggregateError([], 'none'), { code: 'ECONNREFUSED', message: '' });
  const command = new Error('Command failed: git remote -v\nfatal: not a git repository\n');
  /** @type {[Error, string][]} */
  const failures = [
    [new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND example.com') }), 'TypeError: fetch failed: getaddrinfo ENOTFOUND example.com'],
    [new TypeError('fetch failed', { cause: refused }), 'TypeError: fetch failed: ECONNREFUSED'],
    [new Error('No remotes', { cause: command }), 'No remotes: fatal: not a git repository'],
    [new Error('Cannot read it: Error: gone', { cause: new Error('gone') }), 'Cannot read it: Error: gone'],
  ];
  const circular = new Error('round');
  circular.cause = circular;
  failures.push([circular, 'round']);
  for (const [error, reason] of failures) {
    const fail = async () => { throw error; };
    await assert.rejects(loadProject({ root, extensions: [{ name: 'failing', readSnapshot: fail }] }), {
      message: `Cannot read the tasks of "failing": ${reason}. To go without it, name the extensions to use with --only`,
    });
    const { contributions } = await loadProject({ root, extensions: [{ name: 'failing', contribute: fail }] });
    assert.equal(contributions[0]?.error?.replace(/^Error: /, ''), reason);
  }
});

test('a file named from a subdirectory still belongs to the project around it', t => {
  const root = project(t);
  const docs = join(root, 'docs');
  mkdirSync(join(root, 'nested'));
  writeFileSync(join(root, 'nested', 'ROADMAP.md'), '- [ ] Nested\n');
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Roadmap\n\n[Nested](nested/ROADMAP.md)\n');
  assert.deepEqual(ready(docs, '../ROADMAP.md').titles, ['Roadmap', 'Nested']);
  assert.equal(ready(docs, '../ROADMAP.md', '--strict').status, 0);
  const { stdout } = spawnSync(process.execPath, [cli, 'ready', 'plan.md'], { cwd: docs, encoding: 'utf8', env });
  assert.ok(stdout.includes(`[ ] Plan \u2014 ${join('docs', 'plan.md')}:1`), stdout);

  // A store that cannot be used says nothing about the file.
  mkdirSync(join(docs, TRACKER_DIRS[0]));
  mkdirSync(join(docs, TRACKER_DIRS[1]));
  assert.equal(ready(docs).code, 'ETWOSTORES');
  assert.deepEqual(ready(docs, 'plan.md').titles, ['Plan']);
});

test('what cannot be read is said in plain words', t => {
  const root = project(t);
  assert.equal(ready(root, 'gone.md').error, 'There is no file gone.md');
  assert.match(ready(root, 'docs').error ?? '', /^docs is a directory\./);
  const empty = join(root, '..', 'empty');
  mkdirSync(empty);
  const { code, error } = ready(root, '--root', empty);
  assert.equal(code, 'ENOSTORE');
  assert.match(error ?? '', /ROADMAP\.md.*diarium/);
  assert.ok(error?.includes(`in ${empty}`));
  assert.doesNotMatch(error ?? '', /any parent/);
});

test('a config saved with a byte order mark is read', t => {
  const root = project(t);
  writeFileSync(join(root, 'diarie.config.json'), '\uFEFF{"extensions":["hello-world"]}');
  assert.deepEqual(ready(root).messages, ['Hello from Diarie!']);
});

test('a plan without checkboxes does not look finished', t => {
  const root = project(t);
  const run = (/** @type {string[]} */ ...args) => spawnSync(process.execPath, [cli, 'ready', ...args], { cwd: root, encoding: 'utf8', env }).stdout;
  writeFileSync(join(root, 'ROADMAP.md'), '# Next\n\n- Write the parser\n');
  assert.match(run('--only', 'roadmap'), /^Open candidates \(0\)\nNothing to check off was found.*`diarie how`/);
  assert.match(JSON.parse(run('--only', 'roadmap', '--json')).hint, /^Nothing to check off/);
  assert.match(run('--only', 'roadmap', '--filter', 'pending'), /Nothing to check off/);
  assert.doesNotMatch(run(), /Nothing to check off/, 'the store has tasks');
  writeFileSync(join(root, 'ROADMAP.md'), '- [x] Done\n');
  assert.doesNotMatch(run('--only', 'roadmap'), /Nothing to check off/, 'it is finished');
  assert.match(run('--only', 'roadmap', '--filter', 'pending'), /No matches for pending .*checklist items: 1/);
});

test('a default roadmap stays in its project unless the caller names the file', { skip: process.platform === 'win32' }, async t => {
  const root = project(t);
  const road = join(root, 'ROADMAP.md');
  rmSync(road);
  symlinkSync('../outside.md', road);

  for (const read of [loadProject, howProject, lintProject]) {
    await assert.rejects(read({ root }), { code: 'EREAD', message: /ROADMAP\.md.*outside the project/ });
  }
  assert.equal(ready(root, '--only', 'roadmap').code, 'EREAD');
  assert.deepEqual(ready(root, 'ROADMAP.md').titles, ['Outside']);

  rmSync(road);
  symlinkSync('docs/plan.md', road);
  assert.deepEqual(ready(root, '--only', 'roadmap').titles, ['Plan']);
});
