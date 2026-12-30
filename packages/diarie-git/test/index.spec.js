/**
 * Against real repositories, made for each test.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import extension from 'diarie-git';
import { factNamespace } from 'diarie/extensions';
import { checkExtension } from 'diarie/extensions/testing';

/** @import { TestContext } from 'node:test' */
/** @import { ContributorOutput, Fact } from 'diarie/extensions' */

const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main'];

/**
 * @param {TestContext} t
 * @returns {string}
 */
function directory (t) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-git-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @returns {string}
 */
function git (cwd, ...args) {
  return execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/**
 * @param {string} root
 * @param {string} message
 * @returns {string}
 */
function commit (root, message) {
  // Through stdin, since the longest messages here are too long for an argument.
  execFileSync('git', [...IDENTITY, 'commit', '--quiet', '--allow-empty', '--cleanup=verbatim', '-F', '-'], { cwd: root, input: message });
  return git(root, 'rev-parse', 'HEAD');
}

/**
 * @param {TestContext} t
 * @param {string[]} messages
 * @returns {{root:string,hashes:string[]}}
 */
function repository (t, ...messages) {
  const root = directory(t);
  git(root, 'init', '--quiet');
  return { root, hashes: messages.map(message => commit(root, message)) };
}

/**
 * @param {string[]} ids As `namespace/id`.
 * @returns {Fact[]}
 */
function tasks (...ids) {
  return ids.map(full => {
    const separator = full.lastIndexOf('/');
    const namespace = full.slice(0, separator);
    const id = full.slice(separator + 1);
    return {
      kind: 'declaration',
      entity: 'task',
      key: { namespace: factNamespace(namespace), id },
      payload: { status: 'pending', type: 'task' },
      at: { file: 'tasks.yml' },
    };
  });
}

/**
 * @param {string} root
 * @param {Fact[]} [facts]
 * @returns {Promise<ContributorOutput>}
 */
function contribute (root, facts = tasks('a/T-1', 'a/T-2', 'b/T-3')) {
  return extension.contribute({
    root, facts, items: [], tasks: [], signal: new AbortController().signal,
  });
}

/**
 * @param {string} root
 * @param {Fact[]} [facts]
 * @returns {Promise<string[]>}
 */
async function claimed (root, facts) {
  const { observations = [] } = await contribute(root, facts);
  return observations.map(({ about }) => `${about.namespace}/${about.id}`);
}

test('keeps to the extension contract', async t => {
  const { root } = repository(t, 'Closes T-1');
  assert.deepEqual(await checkExtension(extension, { root, facts: tasks('a/T-1') }), []);
});

test('finds what a commit says it completes, and where it says so', async t => {
  const { hashes: [hash], root } = repository(t, 'feat: a thing\n\nWork.\n\nCloses T-1');
  const { coverage, observations = [] } = await contribute(root);
  assert.equal(coverage?.[0]?.state, 'complete');
  assert.deepEqual(observations.map(({ at }) => at), [{ revision: hash }]);
  assert.equal(observations[0]?.payload.title, 'feat: a thing');
  assert.match(observations[0]?.payload.date ?? '', /^\d{4}-\d\d-\d\d$/);
});

test('reads every form it promises, and nothing else', async t => {
  for (const [message, expected] of /** @type {const} */ ([
    ['Closes T-1', ['a/T-1']],
    ['fixes: `T-1`.', ['a/T-1']],
    ['Completes a/T-1, T-2 and b/T-3', ['a/T-1', 'a/T-2', 'b/T-3']],
    ['Closes T-1,\nT-2, and T-3.', ['a/T-1', 'a/T-2', 'b/T-3']],
    ['x\n\nFixes: T-1\nCloses: T-1', ['a/T-1']],
    ['Closes T-1 & T-2', ['a/T-1', 'a/T-2']],
    ['Closes T-9', []],
    ['Closes t-1', []],
    ['Closes a/T-3', []],
    ['Closes #1', []],
    ['See T-1. Encloses T-1. Closes the gap in T-1', []],
    ['Closes', []],
    ['', []],
  ])) {
    const { root } = repository(t);
    git(root, 'commit', '--allow-empty', '--allow-empty-message', '--cleanup=verbatim', '-m', message);
    assert.deepEqual(await claimed(root), expected, JSON.stringify(message));
  }
});

test('completion claims preserve punctuation in task IDs and respect backticks', async t => {
  const facts = tasks('a/T-1', 'a/T-1-', 'a/T-1.', 'a/T-2');
  const { root } = repository(t, 'Fixes `T-1-`, T-1. and T-2.');
  assert.deepEqual(await claimed(root, facts), ['a/T-1-', 'a/T-1.', 'a/T-2']);
  const quoted = repository(t, 'Closes `a/T-1.`, T-1- and `T-2.`');
  assert.deepEqual(await claimed(quoted.root, facts), ['a/T-1.', 'a/T-1-']);
});

test('reads GitHub issues the way GitHub writes them', async t => {
  const facts = tasks('T/1', 'Me/App/#12', 'Me/App/#1', 'other/lib/#7');
  for (const [message, expected] of /** @type {const} */ ([
    ['fix: parser (fixes #12)', ['Me/App/#12']],
    ...['close', 'closed', 'fix', 'fixed', 'resolve', 'resolves', 'Resolved'].map(word => /** @type {const} */ ([`${word} #12.`, ['Me/App/#12']])),
    ['Fixes: #12, #1 and #7', ['Me/App/#12', 'Me/App/#1', 'other/lib/#7']],
    ['Fixes me/app#12 & OTHER/lib#7', ['Me/App/#12', 'other/lib/#7']],
    ['Fixes https://github.com/me/app/issues/12', ['Me/App/#12']],
    ['Fixes someone/else#12', []],
    ['Fixes #123, see #12', []],
    ['Fixes #12abc', []],
    ['Fixes #99', []],
    ['See #12. Prefixes #12', []],
    ['fix 1, resolved 1, close T/1', []],
  ])) {
    const { root } = repository(t, message);
    assert.deepEqual(await claimed(root, facts), expected, message);
  }
});

test('a repeated closing keyword starts a new claim even after a list separator', async t => {
  const facts = tasks('Me/App/#12', 'Me/App/#15', 'a/closes', 'a/T-1');
  for (const separator of [', ', ' and ', ', and ', ' & ']) {
    const message = `Fixes #12${separator}closes #15, T-1`;
    const { root } = repository(t, message);
    assert.deepEqual(await claimed(root, facts), ['Me/App/#12', 'Me/App/#15', 'a/T-1'], message);
  }
});

test('a short ID that two trackers share is reported, not guessed', async t => {
  const { root } = repository(t, 'Closes T-1', 'Closes b/T-1');
  const facts = tasks('a/T-1', 'b/T-1');
  assert.deepEqual(await claimed(root, facts), ['b/T-1']);
  const { coverage, messages = [] } = await contribute(root, facts);
  assert.equal(coverage?.[0]?.state, 'partial');
  assert.match(messages.join('\n'), /completes T-1, which could be a\/T-1 or b\/T-1/);
});

test('a reverted commit says nothing, until the revert is undone', async t => {
  const { hashes: [first = ''], root } = repository(t, 'Closes T-1');
  const revert = commit(root, `Revert "Closes T-1"\n\nThis reverts commit ${first}.`);
  assert.deepEqual(await claimed(root), []);
  commit(root, `Reapply "Closes T-1"\n\nThis reverts commit ${revert}.`);
  const { observations = [] } = await contribute(root);
  assert.deepEqual(observations.map(({ at }) => at), [{ revision: first }]);
});

test('a hostile message is only text', async t => {
  const { root } = repository(
    t,
    '--output=/tmp/x $(touch pwned) `id`; Closes T-1\u001B[2J\n\nCloses ../../etc/passwd, __proto__, constructor, toString',
    `Closes ${'a'.repeat(200_000)}`,
    `Closes ${'a, '.repeat(50_000)}!`
  );
  const start = performance.now();
  assert.deepEqual(await claimed(root), ['a/T-1']);
  assert.ok(performance.now() - start < 5000, 'a long message must not stall it');
});

test('says when it could not see all of the history', async t => {
  const { root } = repository(t, 'Closes T-1', 'Closes T-2');
  const clone = join(directory(t), 'clone');
  git(root, 'clone', '--quiet', '--depth=1', pathToFileURL(root).href, clone);
  const { coverage, observations } = await contribute(clone);
  assert.deepEqual([coverage?.[0]?.state, observations?.length], ['partial', 1]);

  const ambiguous = await contribute(clone, tasks('a/T-2', 'b/T-2'));
  const gap = ambiguous.coverage?.[0];
  assert.ok(gap?.state === 'partial');
  assert.match(gap.reason, /shallow clone/);
  assert.match(gap.reason, /more than one possible task/);
});

test('a repository without commits is empty, but one that cannot be read is an error', async t => {
  const { root } = repository(t);
  const { coverage, observations } = await contribute(root);
  assert.deepEqual([coverage?.[0]?.state, observations], ['complete', []]);

  const missing = directory(t);
  // Stop Git walking up into a repository that contains the temporary directory.
  writeFileSync(join(missing, '.git'), 'gitdir: ./missing\n');
  await assert.rejects(contribute(missing), { code: 'EGIT', message: /^Cannot read the Git history: .*repository/ });

  for (const [file, content] of /** @type {const} */ ([
    ['HEAD', `${'1'.repeat(40)}\n`], ['refs/heads/main', `${'1'.repeat(40)}\n`], ['refs/heads/main', 'garbage\n'],
  ])) {
    const broken = repository(t, 'Closes T-1').root;
    writeFileSync(join(broken, '.git', file), content);
    await assert.rejects(contribute(broken), { code: 'EGIT' }, `${file}: ${content}`);
  }

  const { PATH } = process.env;
  t.after(() => { process.env['PATH'] = PATH; });
  process.env['PATH'] = root;
  await assert.rejects(contribute(root), { code: 'EGIT', message: /git/ });
});

test('works in a worktree, a subfolder and on a detached HEAD, whatever GIT_DIR says', async t => {
  const { root } = repository(t, 'Closes T-1');
  const worktree = join(directory(t), 'tree');
  git(root, 'worktree', 'add', '--quiet', '--detach', worktree);
  mkdirSync(join(root, 'sub'));
  const other = repository(t, 'Closes T-2').root;
  t.after(() => { delete process.env['GIT_DIR']; });
  process.env['GIT_DIR'] = join(other, '.git');
  for (const dir of [root, worktree, join(root, 'sub')]) assert.deepEqual(await claimed(dir), ['a/T-1'], dir);
});

test('knows what has not reached the default branch', async t => {
  /** @type {Fact[]} */
  const issue = tasks('a/T-1').flatMap(fact => fact.kind === 'declaration' ? { ...fact, at: { url: 'https://example.com/1' } } : []);
  const merged = async (/** @type {string} */ root) => {
    const { messages = [], observations = [] } = await contribute(root, issue);
    return { merged: observations.map(({ payload }) => payload.merged), unsure: messages.length };
  };
  const { root: origin } = repository(t, 'Closes T-1');
  const remoteTask = await contribute(origin, issue);
  const localTask = await contribute(origin);
  assert.equal(remoteTask.coverage?.[0]?.state, 'partial', 'no way to check a merge');
  assert.equal(localTask.coverage?.[0]?.state, 'complete', 'a local task does not need a merge');
  assert.deepEqual(await merged(origin), { merged: [undefined], unsure: 1 }, 'nothing to be merged into');

  const root = join(directory(t), 'clone');
  git(origin, 'clone', '--quiet', '.', root);
  git(root, 'switch', '--quiet', '-c', 'feature');
  commit(root, 'Fixes T-1');
  assert.deepEqual(await merged(root), { merged: [false, true], unsure: 0 });

  // As when a CI job fetches the branches it needs.
  git(root, 'remote', 'set-head', 'origin', '--delete');
  assert.deepEqual(await merged(root), { merged: [false, true], unsure: 0 });
  git(root, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
  assert.deepEqual(await merged(root), { merged: [undefined, undefined], unsure: 1 }, 'main or master?');
  git(root, 'remote', 'set-head', 'origin', 'master');
  assert.deepEqual(await merged(root), { merged: [true, true], unsure: 0 });

  // A fork's issues are where it came from.
  git(root, 'update-ref', 'refs/remotes/upstream/main', 'HEAD~1');
  assert.deepEqual(await merged(root), { merged: [false, true], unsure: 0 });

  git(root, 'switch', '--quiet', '--orphan', 'other');
  commit(root, 'Unrelated. Closes T-1');
  assert.deepEqual(await merged(root), { merged: [undefined], unsure: 1 }, 'no history in common');
});

test('gives the day in UTC, and none for a time that no calendar has', async t => {
  const { root } = repository(t);
  for (const [when, expected] of /** @type {const} */ ([
    ['2026-05-06T03:00:00+09:00', '2026-05-05'],
    ['@99999999999999 +0000', undefined],
  ])) {
    execFileSync('git', [...IDENTITY, 'commit', '--quiet', '--allow-empty', '-m', 'Closes T-1'], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: when } });
    const { observations = [] } = await contribute(root);
    assert.equal(observations[0]?.payload.date, expected);
  }
});
