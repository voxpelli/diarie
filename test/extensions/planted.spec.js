/**
 * A project must not supply the programs that read it. Windows looks for a program in the working
 * directory before PATH, and elsewhere an empty entry in PATH means the working directory. CI runs this
 * on Windows too.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import git from 'diarie-git';
import github from 'diarie-github';
import liggare from 'diarie-liggare';
import tangled from 'diarie-tangled';
import { factNamespace } from 'diarie/extensions';

import { TRACKER_DIRS } from '../../lib/extensions/diarium/schema.js';

/**
 * @param {string} path
 * @returns {string}
 */
const here = path => fileURLToPath(new URL(path, import.meta.url));

const { PATH, platform } = { PATH: process.env['PATH'], platform: process.platform };

test('programs in the project are not run', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-planted-'));
  t.after(() => {
    process.env['PATH'] = PATH;
    rmSync(root, { force: true, recursive: true });
  });
  execFileSync('git', ['init', '--quiet', root]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/me/app']);
  execFileSync('git', ['-C', root, 'remote', 'add', 'tangled', 'https://tangled.org/me.example/app']);
  execFileSync('git', [
    '-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '--allow-empty', '-m', 'Closes T-1',
  ]);
  mkdirSync(join(root, '.liggare'));
  writeFileSync(join(root, '.liggare', 'ledger.sqlite'), 'not empty');

  const ran = join(root, 'ran');
  if (platform === 'win32') {
    // It cannot leave a mark, but it does not understand what Git is asked either.
    copyFileSync(process.execPath, join(root, 'git.exe'));
    writeFileSync(join(root, 'liggare-mcp.cmd'), `@echo ran> "${ran}"\r\n`);
  } else {
    for (const name of ['git', 'liggare-mcp']) writeFileSync(join(root, name), `#!/bin/sh\necho ran > '${ran}'\n`, { mode: 0o755 });
    process.env['PATH'] = `${delimiter}${PATH}`;
  }
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url) => url.startsWith('https://tangled.org/')
    ? new Response(undefined, { status: 307, headers: { location: 'https://knot.example.com/did:plc:a/info/refs' } })
    : Response.json(url.startsWith('https://api.github.com/') ? [] : { records: [] }));

  const { observations } = await git.contribute({
    root,
    facts: [{
      kind: 'declaration', entity: 'task', key: { namespace: factNamespace('a'), id: 'T-1' }, payload: { status: 'pending', type: 'task' }, at: { file: 'tasks.yml' },
    }],
    items: [],
    tasks: [],
    signal: new AbortController().signal,
  });
  assert.equal(observations?.length, 1);
  for (const extension of [github, tangled]) {
    const { facts } = await extension.readSnapshot({ root });
    assert.deepEqual(facts, []);
  }
  // There may be a real one, which cannot read this ledger.
  await assert.rejects(liggare.contribute({ root, facts: [], items: [], tasks: [], signal: new AbortController().signal }), { code: 'ELIGGARE' });
  assert.equal(existsSync(ran), false);
});

test('`migrate` does not run them either', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-planted-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync('git', ['init', '--quiet', root]);
  writeFileSync(join(root, '.gitignore'), `${TRACKER_DIRS[0]}/\n`);
  const ran = join(root, 'ran');
  if (platform === 'win32') copyFileSync(process.execPath, join(root, 'git.exe'));
  else writeFileSync(join(root, 'git'), `#!/bin/sh\necho ran > '${ran}'\n`, { mode: 0o755 });

  const { stderr } = spawnSync(process.execPath, [here('../../cli.js'), 'migrate', here('../fixtures/bd-export.jsonl')], {
    cwd: root, encoding: 'utf8', env: { ...process.env, ...(platform !== 'win32' && { PATH: `${delimiter}${PATH}` }) },
  });
  // Only the real one knows that the store is ignored.
  assert.match(stderr, /GITIGNORED/);
  assert.equal(existsSync(ran), false);
});
