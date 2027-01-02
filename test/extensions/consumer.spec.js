/**
 * CI also copies this file into an empty project with the packed tarball
 * installed. Keep imports on the published surface and Node built-ins.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import { checkExtension } from 'diarie/extensions/testing';
import {
  computeReady, howProject, lintProject, loadProject,
} from 'diarie';

/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../cli.js', import.meta.resolve('diarie')));

/**
 * @param {TestContext} t
 * @returns {string}
 */
function fixture (t) {
  const root = mkdtempSync(join(tmpdir(), 'diarie Åland '));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {number} [status]
 * @param {Record<string, string>} [overrides]
 * @returns {string}
 */
function run (cwd, args, status = 0, overrides = {}) {
  const clean = Object.entries(process.env).filter(([key]) => !/^(?:GIT_.*|DIARIUM_ROOT|TASKS_ROOT)$/i.test(key));
  const result = spawnSync(process.execPath, [cli, ...args, '--json'], {
    cwd,
    env: { ...Object.fromEntries(clean), ...overrides },
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result.stdout;
}

test('the installed CLI compares directories and renders standalone reports', t => {
  const base = fixture(t);
  const head = fixture(t);
  writeFileSync(join(base, 'ROADMAP.md'), '- [ ] Ship change\n');
  writeFileSync(join(head, 'ROADMAP.md'), '- [x] Ship change\n');
  /**
   * @param {string[]} flags
   * @returns {string}
   */
  function diff (...flags) {
    const result = spawnSync(process.execPath, [cli, 'diff', base, ...flags], { cwd: head, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  const html = diff('--html');
  assert.ok(html.includes('<h1>1 roadmap item revised</h1>'));
  assert.equal(html.match(/data:font\/woff2;base64,/g)?.length, 2);
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('/blob/'));
  assert.match(diff('--markdown'), /^# 1 roadmap item revised\n.*## Ship change.*open → checked/s);
  assert.match(diff('--details'), /After · ROADMAP.md:1/);
  assert.match(diff(), /Ship change · open → checked/);
  assert.doesNotMatch(diff('--summary'), /Ship change/);
  assert.match(run(head, ['diff', base, head]), /"state": "checked"/);
  assert.match(run(head, ['diff', base, '--html'], 1), /"EUSAGE"/);
  assert.match(run(head, ['diff', base, base]), /"roadmap": \[\]/);
  const unavailable = run(head, ['diff', base, fixture(t)], 1);
  assert.match(unavailable, /"ENOSTORE"/);
  assert.doesNotMatch(unavailable, /"summary"|"tasks"|"roadmap"/);
  writeFileSync(join(head, 'ROADMAP.md'), Buffer.from([0xC3]));
  assert.match(run(head, ['diff', base], 1), /"EREAD"/);
});

for (const state of /** @type {const} */ (['complete', 'partial', 'unreadable'])) {
  test(`source coverage across the library, guidance and CLI when ${state}`, async t => {
    const root = fixture(t);
    const file = join(root, 'ROADMAP.md');
    mkdirSync(join(root, 'app'));
    writeFileSync(file, '- [ ] Ship �\n\n[App](app/ROADMAP.md)\n');
    writeFileSync(join(root, 'app', 'ROADMAP.md'), '- [ ] Test', state === 'partial' ? 'utf16le' : 'utf8');
    const options = { root, coverage: true };
    const commands = [['ready', '--strict'], ['validate'], ['how', '--coverage']];
    if (state === 'unreadable') {
      writeFileSync(file, Buffer.from([0xC3]));
      for (const read of [loadProject, lintProject, howProject]) {
        await assert.rejects(read(options), { code: 'EREAD' });
      }
      for (const command of commands) assert.match(run(root, command, 1), /"code":\s*"EREAD"/);
      return;
    }
    const project = await loadProject(options);
    assert.equal(project.coverage[0]?.state, state);
    assert.equal(project.items[0]?.title, 'Ship �');
    const live = await howProject(options);
    assert.deepEqual(live.extensions[0]?.coverage, project.coverage);
    assert.deepEqual(live.warnings ?? [], project.warnings);
    assert.equal(Boolean(live.warnings?.length), state === 'partial');
    const lint = await lintProject(options);
    assert.equal(Boolean(lint.incomplete?.length), state === 'partial');
    const status = state === 'partial' ? 2 : 0;
    /** @type {{coverage:unknown}} */
    const ready = JSON.parse(run(root, ['ready', '--strict'], status));
    /** @type {{extensions:Array<{coverage:unknown}>,warnings?:string[]}} */
    const how = JSON.parse(run(root, ['how', '--coverage']));
    /** @type {{clean:boolean, incomplete?:string[]}} */
    const validated = JSON.parse(run(root, ['validate'], status));
    assert.deepEqual(ready.coverage, project.coverage);
    assert.deepEqual(how.extensions[0]?.coverage, project.coverage);
    assert.deepEqual(how.warnings, live.warnings);
    assert.deepEqual(validated.incomplete, lint.incomplete);
    assert.equal(validated.clean, state === 'complete');
  });
}

test('an optional failure is local to the extension in a consumer', async t => {
  const root = fixture(t);
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Ship\n');
  const broken = { name: 'broken', contribute: () => Promise.reject(Object.create(null)) };
  const project = await loadProject({ root, only: ['roadmap', broken] });
  assert.equal(project.contributions[0]?.error, 'Extension failed with an unreadable error');
  assert.equal(project.items[0]?.title, 'Ship');
  const problems = await checkExtension(broken, { root });
  assert.match(problems.join(' '), /unreadable error/);
});

test('migration honours a linked worktree and global exclusions and reports accepted loss', async t => {
  const root = fixture(t);
  const repo = join(root, 'repository');
  const dest = join(root, 'worktree');
  const config = join(root, 'global.cfg');
  const excludes = join(root, 'excludes');
  const env = { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };
  /** @param {string[]} args */
  const git = args => {
    const result = spawnSync('git', args, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git(['init', '-q', repo]);
  git(['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'initial', '--allow-empty']);
  git(['-C', repo, 'worktree', 'add', '-q', '--detach', dest]);
  const input = join(root, 'input.jsonl');
  const example = ['> ~~~js', '> console.log("\\n")', '> ~~~'].join('\n');
  const issue = {
    _type: 'issue',
    status: 'open',
    title: 'Ship',
    priority: 2,
    id: 'A',
    issue_type: 'task',
    description: example + '\\n~~~sh\\nmake test\\n~~~\\n## Acceptance Criteria\\n- Show:\\n  ~~~yaml\\n  - item\\n  ~~~',
    dependencies: [{ type: 'blocks', depends_on_id: 'B' }],
  };
  const original = JSON.stringify(issue) + '\n';
  writeFileSync(input, original);
  const args = ['migrate', input, '--root', dest, '--report', 'migration-review.json'];
  const inherited = { ...env, GIT_DIR: join(repo, '.git'), GIT_WORK_TREE: repo };
  assert.match(run(repo, [...args, '--force'], 1, inherited), /ELOSSY/);
  args.push('--lossy');
  writeFileSync(join(dest, '.gitignore'), '*.yml\n');
  assert.match(run(repo, args, 1, inherited), /GITIGNORED/);
  writeFileSync(join(dest, '.gitignore'), '');
  writeFileSync(excludes, '*.yml\n');
  git(['config', '--file', config, 'core.excludesFile', excludes]);
  assert.match(run(repo, args, 1, inherited), /GITIGNORED/);
  const report = join(dest, 'migration-review.json');
  assert.equal(existsSync(report), false);
  writeFileSync(excludes, '');
  run(repo, args, 0, inherited);
  /** @type {{archive:{path:string,sha256:string},acceptedLoss:boolean}} */
  const data = JSON.parse(readFileSync(report, 'utf8'));
  assert.equal(data.acceptedLoss, true);
  assert.equal(readFileSync(join(dest, data.archive.path), 'utf8'), original);
  assert.equal(data.archive.sha256, createHash('sha256').update(original).digest('hex'));
  const { ready } = computeReady(await loadProject({ root: dest }));
  assert.equal(ready[0]?.description, example + '\n~~~sh\nmake test\n~~~');
  assert.deepEqual(ready[0]?.acceptance_criteria, ['Show:\n~~~yaml\n- item\n~~~']);
  /** @type {{ready:unknown}} */
  const result = JSON.parse(run(dest, ['ready', '--strict']));
  assert.equal(JSON.stringify(result.ready), JSON.stringify(ready));

  // Even an explicitly forced and lossy redo has to pass the next read.
  const decision = { ...issue, issue_type: 'decision', id: 'D', description: 'a\0b', dependencies: [] };
  writeFileSync(input, JSON.stringify(decision));
  const redo = ['migrate', input, '--force', '--lossy', '--report', 'migration-redo.json'];
  assert.match(run(dest, redo, 1, env), /EUSAGE/);
  assert.equal(existsSync(join(dest, 'migration-redo.json')), false);
  assert.equal(readFileSync(join(dest, data.archive.path), 'utf8'), original);
  assert.deepEqual(JSON.parse(run(dest, ['ready', '--strict'])), result);
});
