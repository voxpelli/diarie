import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';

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
 * @param {string} cwd
 * @returns {string[]}
 */
function answer (cwd) {
  const result = run(cwd, 'ready', '--json', '--no-extensions');
  const parsed = JSON.parse(result.stdout);
  if (result.status !== 0) return [parsed.code];
  return [...parsed.ready, ...parsed.candidates ?? []].map(entry => entry.title);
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

  it('a repository without any source still finds a store outside it', t => {
    const base = tree(t, { w: ['store'], 'w/app': ['git'] });
    assert.deepEqual(answer(join(base, 'w/app')), ['Task in w']);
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
});
