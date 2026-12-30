import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';

import { resolveRoot } from 'diarie';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';

/** @import { SpawnSyncReturns } from 'node:child_process' */
/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
const {
  CLAUDE_PLUGIN_ROOT: _plugin, DIARIUM_ROOT: _root, TASKS_ROOT: _tasks, ...env
} = process.env;

/**
 * Lay out a tree. `store`, `roadmap` and `git` say what a directory holds; `gitfile` is the form
 * a worktree or submodule has.
 *
 * @param {TestContext} t
 * @param {Record<string, Array<'store'|'roadmap'|'git'|'gitfile'>>} layout
 * @returns {string}
 */
function tree (t, layout) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'diarie-discovery-')));
  t.after(() => rmSync(base, { force: true, recursive: true }));
  for (const [name, holds] of Object.entries(layout)) {
    const dir = join(base, name);
    mkdirSync(dir, { recursive: true });
    if (holds.includes('git')) mkdirSync(join(dir, '.git'));
    if (holds.includes('gitfile')) writeFileSync(join(dir, '.git'), 'gitdir: elsewhere\n');
    if (holds.includes('roadmap')) writeFileSync(join(dir, 'ROADMAP.md'), `- [ ] Item in ${name}\n`);
    if (holds.includes('store')) {
      const file = join(dir, TRACKER_DIRS[0], 'tasks', 'tasks-main.yml');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `tasks:\n  - {id: T-1, title: Task in ${name}, status: pending, type: task}\n`);
    }
  }
  return base;
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {SpawnSyncReturns<string>}
 */
const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env });

/**
 * As `run`, from a process that a plugin at `plugin` started.
 *
 * @param {string} plugin
 * @param {string} cwd
 * @param {string[]} args
 * @returns {{status:number|null,code:unknown}}
 */
function runInPlugin (plugin, cwd, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [cli, ...args, '--json'], {
    cwd, encoding: 'utf8', env: { ...env, CLAUDE_PLUGIN_ROOT: plugin },
  });
  return { status, code: JSON.parse(stdout).code };
}

/**
 * @param {string} cwd
 * @returns {string[]}
 */
function answer (cwd) {
  const result = run(cwd, 'ready', '--json', '--no-extensions');
  const parsed = JSON.parse(result.stdout);
  if (result.status !== 0) return [parsed.code];
  return [...parsed.ready, ...parsed.items ?? []].map(entry => entry.title);
}

describe('which project a plain command reads', () => {
  it('a package roadmap does not hide the store above it', t => {
    const base = tree(t, { r: ['store', 'git'], 'r/pkg/src': [], 'r/pkg': ['roadmap'] });
    assert.deepEqual(answer(join(base, 'r/pkg/src')), ['Task in r']);
    assert.deepEqual(answer(join(base, 'r/pkg')), ['Task in r']);
  });

  it('the store and the roadmap beside it are read together', t => {
    const base = tree(t, { r: ['store', 'roadmap', 'git'], 'r/pkg': ['roadmap'] });
    assert.deepEqual(answer(join(base, 'r/pkg')), ['Task in r', 'Item in r']);
  });

  for (const git of /** @type {const} */ (['git', 'gitfile'])) {
    it(`a separate repository with a roadmap keeps it, whatever store is outside (${git})`, t => {
      const base = tree(t, { w: ['store', 'git'], 'w/app': ['roadmap', git], 'w/app/src': [] });
      assert.deepEqual(answer(join(base, 'w/app/src')), ['Item in w/app']);
    });
  }

  it('an empty checkout inherits neither a store nor its configured roadmap', t => {
    const base = tree(t, { w: ['store', 'roadmap'], 'w/app': ['git'], 'w/app/src': [], 'w/other': ['gitfile'] });
    const outside = join(base, 'w');
    writeFileSync(join(outside, 'app', '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(outside, 'plan.md'), '- [ ] Outer plan\n');
    writeFileSync(join(outside, 'diarie.config.json'), '{"extensions":[["roadmap",{"files":["plan.md"]}]]}');
    for (const cwd of [join(outside, 'app', 'src'), join(outside, 'other')]) {
      assert.deepEqual(answer(cwd), ['ENOSTORE']);
      const plain = run(cwd, 'ready', '--json');
      assert.equal(plain.status, 1);
      assert.equal(JSON.parse(plain.stdout).code, 'ENOSTORE');
      assert.throws(() => resolveRoot({ cwd }), { code: 'ENOSTORE' });
      assert.equal(resolveRoot({ cwd, root: outside }), outside);
      const explicit = run(cwd, 'ready', '--root', outside, '--json');
      assert.equal(explicit.status, 0);
      assert.equal(JSON.parse(explicit.stdout).items[0].title, 'Outer plan');
    }
  });

  it('a named file stays relative to cwd when the environment selects a different store', t => {
    const base = tree(t, { here: ['store', 'roadmap'], shared: ['store', 'roadmap'] });
    const cwd = join(base, 'here');
    const shared = join(base, 'shared');
    const read = (/** @type {string[]} */ flags) => {
      const result = spawnSync(process.execPath, [cli, 'ready', 'ROADMAP.md', '--json', ...flags], {
        cwd, encoding: 'utf8', env: { ...env, DIARIUM_ROOT: shared },
      });
      assert.equal(result.status, 0, result.stdout);
      return JSON.parse(result.stdout);
    };
    const combined = read(['--extension', 'diarium']);
    assert.equal(combined.items[0].title, 'Item in here');
    assert.equal(combined.ready[0].title, 'Task in shared');
    const local = read([]);
    assert.equal(local.items[0].source.file, 'ROADMAP.md');
    assert.deepEqual(local.ready, []);
    assert.equal(read(['--extension', 'diarium', '--root', cwd]).ready[0].title, 'Task in here');
    assert.throws(() => resolveRoot({ cwd, root: '' }), { code: 'EUSAGE' });
  });

  it('a roadmap outside the repository is somebody else\'s', t => {
    const base = tree(t, { h: ['roadmap'], 'h/app': ['git'], 'h/app/src': [] });
    assert.deepEqual(answer(join(base, 'h/app/src')), ['ENOSTORE']);
  });

  it('with roadmaps only, or stores only, the nearest one wins', t => {
    const roadmaps = tree(t, { r: ['roadmap', 'git'], 'r/pkg': ['roadmap'] });
    assert.deepEqual(answer(join(roadmaps, 'r/pkg')), ['Item in r/pkg']);
    const stores = tree(t, { r: ['store', 'git'], 'r/pkg': ['store'] });
    assert.deepEqual(answer(join(stores, 'r/pkg')), ['Task in r/pkg']);
  });

  it('without git, a store anywhere above wins', t => {
    const base = tree(t, { r: ['store'], 'r/pkg': ['roadmap'] });
    assert.deepEqual(answer(join(base, 'r/pkg')), ['Task in r']);
  });

  it('`how` names a roadmap it went past, unless the root roadmap links to it', t => {
    const base = tree(t, { r: ['store', 'git'], 'r/pkg': ['roadmap'] });
    const cwd = join(base, 'r/pkg');
    assert.deepEqual(JSON.parse(run(cwd, 'how', '--json').stdout).notRead, [join('pkg', 'ROADMAP.md')]);
    assert.match(run(cwd, 'how').stdout, /Not read: pkg.ROADMAP\.md/);
    writeFileSync(join(base, 'r/ROADMAP.md'), '[Package](pkg/ROADMAP.md)\n');
    assert.equal(JSON.parse(run(cwd, 'how', '--json').stdout).notRead, undefined);
  });

  it('how reports a broken roadmap it passed over without losing the selected project', { skip: process.platform === 'win32' }, t => {
    const base = tree(t, { r: ['store', 'roadmap', 'git'], 'r/pkg': [] });
    const cwd = join(base, 'r/pkg');
    symlinkSync('moved.md', join(cwd, 'ROADMAP.md'));
    const result = run(cwd, 'how', '--json');
    assert.equal(result.status, 0, result.stderr);
    const { notRead, root } = JSON.parse(result.stdout);
    assert.equal(root, join(base, 'r'));
    assert.deepEqual(notRead, [join('pkg', 'ROADMAP.md')]);
    const selected = run(cwd, 'how', 'ROADMAP.md', '--json');
    assert.equal(selected.status, 1);
    assert.equal(JSON.parse(selected.stdout).code, 'ENOSOURCE');
  });

  it('a roadmap inside an installed plugin is refused, unless --root names it', t => {
    const base = tree(t, { 'git/skills': [], git: ['roadmap', 'git'], 'plain/skills': [], plain: ['roadmap'] });
    for (const name of ['git', 'plain']) {
      const plugin = join(base, name);
      for (const cwd of [plugin, join(plugin, 'skills')]) {
        assert.deepEqual(runInPlugin(plugin, cwd, 'ready'), { status: 1, code: 'EPLUGINSTORE' });
      }
      assert.deepEqual(runInPlugin(plugin, plugin, 'ready', 'ROADMAP.md'), { status: 1, code: 'EPLUGINSTORE' });
      assert.equal(runInPlugin(plugin, plugin, 'ready', '--root', plugin).status, 0);
    }
    const mine = tree(t, { mine: ['roadmap', 'git'] });
    assert.equal(runInPlugin(join(base, 'git'), join(mine, 'mine'), 'ready').status, 0);
  });

  it('an empty Git marker stops discovery without selecting a shared extension root', t => {
    const base = tree(t, { r: ['git'], 'r/sub': [] });
    const cwd = join(base, 'r/sub');
    const how = () => JSON.parse(run(cwd, 'how', '--only', 'github', '--json').stdout).root;
    assert.equal(how(), cwd);
    writeFileSync(join(base, 'r', '.git', 'HEAD'), 'ref: refs/heads/main\n');
    assert.equal(how(), join(base, 'r'));
  });

  it('a plugin without a store or roadmap is not read by an extension either', t => {
    const base = tree(t, { git: ['git'], 'git/sub': [], bare: [] });
    for (const [plugin, cwd] of /** @type {const} */ ([['git', 'git/sub'], ['bare', 'bare']])) {
      const result = runInPlugin(join(base, plugin), join(base, cwd), 'ready', '--only', 'hello-world', '--only', 'github');
      assert.deepEqual(result, { status: 1, code: 'EPLUGINSTORE' });
    }
  });

  it('an explicit root that is not a directory is refused, whatever is to be read', t => {
    const base = tree(t, { a: ['roadmap'] });
    const file = join(base, 'a', 'ROADMAP.md');
    for (const root of [join(base, 'gone'), file]) {
      for (const [code, ...args] of [
        ['ENOSTORE'], ['ENOSTORE', '--only', 'roadmap'], ['ENOSTORE', '--extension', 'hello-world'], ['ENOSOURCE', 'x.md'], ['ENOSOURCE', file],
      ]) {
        const { status, stderr, stdout } = run(base, 'ready', ...args, '--root', root, '--json');
        assert.equal(status, 1);
        assert.equal(JSON.parse(stdout || '{}').code, code, `${args.join(' ')}: ${stderr}`);
      }
    }
  });

  it('a broken link is unreadable, not absent', { skip: process.platform === 'win32' }, t => {
    const tasks = join(TRACKER_DIRS[0], 'tasks');
    for (const [name, code] of /** @type {const} */ ([
      ['ROADMAP.md', 'ENOSOURCE'], ['diarie.config.json', 'ECONFIG'], [tasks, 'EREAD'], [join(TRACKER_DIRS[0], 'decisions'), 'EREAD'],
    ])) {
      const base = tree(t, { a: ['store'] });
      const path = join(base, 'a', name);
      rmSync(path, { force: true, recursive: true });
      for (const target of ['gone', path]) {
        symlinkSync(target, path);
        for (const command of ['ready', 'validate']) {
          const { status, stderr, stdout } = run(join(base, 'a'), command, '--json');
          assert.equal(status, 1, `${name} in ${command}`);
          const expected = name === 'ROADMAP.md' && target === path ? 'EREAD' : code;
          assert.equal(JSON.parse(stdout || '{}').code, expected, `${name} in ${command}: ${stderr}`);
        }
        rmSync(path);
      }
    }
    const linked = tree(t, { a: [] });
    symlinkSync('gone', join(linked, 'a', 'ROADMAP.md'));
    assert.match(run(join(linked, 'a'), 'ready').stderr, /ROADMAP\.md is a link to something that does not exist/);
  });

  it('a project without a default source can use the Markdown file it already has', t => {
    const base = tree(t, { app: ['git'] });
    const cwd = join(base, 'app');
    writeFileSync(join(cwd, 'TODO.md'), '# Work\n\n- [ ] Ship\n');
    const missing = run(cwd, 'ready', '--json');
    assert.equal(missing.status, 1);
    const { code, error } = JSON.parse(missing.stdout);
    assert.equal(code, 'ENOSTORE');
    assert.match(error, /diarie how TODO\.md/);
    assert.doesNotMatch(error, /diarie init/);
    const named = run(cwd, 'how', 'TODO.md', '--json');
    assert.equal(named.status, 0, named.stdout);
    assert.deepEqual(JSON.parse(named.stdout).extensions[0].guidance.files, ['TODO.md']);
  });

  it('a search that finds nothing names where it started, not the filesystem root', t => {
    const base = tree(t, { 'a/b': [] });
    const { error } = JSON.parse(run(join(base, 'a/b'), 'ready', '--json').stdout);
    assert.ok(error.includes(`${join(base, 'a/b')} or any parent`), error);
    const explicit = JSON.parse(run(base, 'ready', '--json', '--root', join(base, 'a')).stdout);
    assert.ok(explicit.error.includes(`in ${join(base, 'a')} \u2014`), explicit.error);
  });

  it('`how` does not describe a store that is not there', t => {
    const base = tree(t, { a: ['roadmap'], b: ['store'] });
    const missing = run(join(base, 'a'), 'how', '--only', 'diarium', '--json');
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).code, 'ENOSTORE');
    assert.equal(run(join(base, 'b'), 'how', '--only', 'diarium').status, 0);
  });
});
