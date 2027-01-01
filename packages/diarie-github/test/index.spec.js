/**
 * Real Git remotes, and a GitHub that answers from a list of issues.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import github from 'diarie-github';
import { checkExtension } from 'diarie/extensions/testing';
import {
  computeReady, howProject, lintProject, loadProject, reconcileProject,
} from 'diarie';

/** @import { TestContext } from 'node:test' */
/** @import { Snapshot } from 'diarie/extensions' */

const { GH_TOKEN, GITHUB_TOKEN } = process.env;
beforeEach(() => {
  delete process.env['GITHUB_TOKEN'];
  delete process.env['GH_TOKEN'];
});
afterEach(() => {
  if (GITHUB_TOKEN !== undefined) process.env['GITHUB_TOKEN'] = GITHUB_TOKEN;
  if (GH_TOKEN !== undefined) process.env['GH_TOKEN'] = GH_TOKEN;
});

/**
 * @param {TestContext} t
 * @param {Record<string, string>} [remotes]
 * @returns {string}
 */
function checkout (t, remotes) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-github-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync('git', ['init', '--quiet', root]);
  for (const [name, url] of Object.entries(remotes ?? { origin: 'https://github.com/me/app.git' })) execFileSync('git', ['-C', root, 'remote', 'add', name, url]);
  return root;
}

/**
 * @param {number} number
 * @param {object} [overrides]
 * @param {string} [repository]
 * @returns {object}
 */
function issue (number, overrides, repository = 'me/app') {
  return {
    number,
    title: `Issue ${number}`,
    state: 'open',
    updated_at: '2026-05-05T10:00:00Z',
    html_url: `https://github.com/${repository}/issues/${number}`,
    repository_url: `https://api.github.com/repos/${repository}`,
    labels: [],
    issue_dependencies_summary: { blocked_by: 0 },
    sub_issues_summary: { total: 0, completed: 0 },
    unknown_future_field: true,
    ...overrides,
  };
}

/**
 * @param {TestContext} t
 * @param {Record<string, object[]|Response>} answers By path, without paging.
 * @returns {{url:string,authorization:string|undefined}[]} What was asked for.
 */
function answer (t, answers) {
  /** @type {{url:string,authorization:string|undefined}[]} */
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url, /** @type {RequestInit} */ { headers, signal }) => {
    signal?.throwIfAborted();
    calls.push({ url, authorization: new Headers(headers).get('authorization') ?? undefined });
    const { hostname, pathname, searchParams } = new URL(url);
    assert.equal(hostname, 'api.github.com');
    const found = answers[pathname.replace('/repos/', '')];
    if (!found) return new Response('{}', { status: 404 });
    if (found instanceof Response) return found.clone();
    const page = Number(searchParams.get('page'));
    const more = found.length > page * 100;
    return Response.json(found.slice((page - 1) * 100, page * 100), { headers: more ? { link: '<https://api.github.com/x>; rel="next"' } : {} });
  });
  return calls;
}

/**
 * @param {string} root
 * @returns {Promise<Snapshot>}
 */
function read (root) {
  return github.readSnapshot({ root });
}

/**
 * @param {Snapshot} snapshot
 * @returns {string[]}
 */
function summary ({ facts }) {
  return facts.map(fact => {
    if (fact.kind === 'declaration') return `${fact.key.namespace}${fact.key.id} ${fact.payload.status}`;
    if (fact.kind === 'relation' && fact.relation !== 'links-to') return `${fact.from.id} ${fact.relation} ${fact.to.namespace}${fact.to.id}`;
    return fact.kind;
  });
}

test('keeps to the extension contract', async t => {
  answer(t, { 'me/app/issues': [issue(1)] });
  assert.deepEqual(await checkExtension(github, { root: checkout(t) }), []);
});

/**
 * @param {string} name
 * @param {string} day
 * @returns {object}
 */
function event (name, day) {
  return { event: name, created_at: `${day}T10:00:00Z`, actor: {} };
}

test('an issue that was opened again says so', async t => {
  const calls = answer(t, {
    'me/app/issues': [issue(1, { state_reason: 'reopened' }), issue(2), issue(3, { state_reason: 'reopened' })],
    'me/app/issues/1/events': [event('reopened', '2026-04-01'), event('closed', '2026-04-02'), event('reopened', '2026-04-03'), event('labeled', '2026-05-05')],
    'me/app/issues/3/events': [],
  });
  const { facts } = await read(checkout(t));
  assert.deepEqual(facts.map(fact => fact.kind === 'declaration' && fact.payload.reopened), ['2026-04-03', undefined, undefined]);
  assert.equal(calls.length, 3, 'only the ones that were opened again');
});

test('open issues are tasks, and pull requests are not', async t => {
  const calls = answer(t, {
    'me/app/issues': [issue(2, { labels: [{ name: 'bug' }, 'old', {}] }), issue(1, { pull_request: {} })],
  });
  const { coverage, facts } = await read(checkout(t));
  assert.deepEqual(facts, [{
    kind: 'declaration',
    entity: 'task',
    key: { namespace: 'me/app', id: '#2' },
    payload: { title: 'Issue 2', status: 'pending', type: 'task', labels: ['bug', 'old'], updated: '2026-05-05' },
    at: { url: 'https://github.com/me/app/issues/2' },
  }]);
  assert.equal(coverage[0]?.state, 'complete');
  assert.deepEqual(calls.map(({ authorization }) => authorization), [undefined], 'a public repository needs no key, and one request');
});

test('blockers and open sub-issues hold an issue back, also from another repository', async t => {
  answer(t, {
    'me/app/issues': [
      issue(1, { issue_dependencies_summary: { blocked_by: 2 } }),
      issue(2, { sub_issues_summary: { total: 2, completed: 1 } }),
      issue(3),
      issue(4, { sub_issues_summary: { total: 1, completed: 1 } }),
    ],
    'me/app/issues/1/dependencies/blocked_by': [issue(3), issue(9, {}, 'other/lib'), issue(8, { state: 'closed' })],
    'me/app/issues/2/sub_issues': [issue(3), issue(7, { state: 'closed' })],
  });
  assert.deepEqual(summary(await read(checkout(t))), [
    'me/app#1 pending', 'me/app#2 pending', 'me/app#3 pending', 'me/app#4 pending', 'other/lib#9 pending',
    '#1 depends-on me/app#3', '#1 depends-on other/lib#9', '#2 contains me/app#3',
  ]);
});

test('a blocker that you may not see still blocks', async t => {
  answer(t, {
    'me/app/issues': [issue(1, { issue_dependencies_summary: { blocked_by: 1 } })],
    'me/app/issues/1/dependencies/blocked_by': [],
  });
  assert.deepEqual(summary(await read(checkout(t))), ['me/app#1 pending', '#1 depends-on me/app#1-unseen-blocker']);
});

/**
 * @param {number} length
 * @returns {object[]}
 */
function many (length) {
  return Array.from({ length }, (_, index) => issue(index + 1));
}

test('reads every page, and says when it stopped', async t => {
  const root = checkout(t);
  answer(t, { 'me/app/issues': many(250) });
  const all = await read(root);
  assert.deepEqual([all.facts.length, all.coverage[0]?.state], [250, 'complete']);
  t.mock.restoreAll();
  answer(t, { 'me/app/issues': many(1001) });
  const some = await read(root);
  assert.deepEqual([some.facts.length, some.coverage[0]?.state], [1000, 'partial']);
});

test('what GitHub refuses is an error that says what to do', async t => {
  const root = checkout(t);
  for (const [response, message] of /** @type {const} */ ([
    [new Response('{}', { status: 404 }), /has no repos\/me\/app\/issues.*or it is private\. Set GITHUB_TOKEN/],
    [
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' } }),
      /rate limit is used up until 2027-01-15T08:00:00\.000Z\. Set GITHUB_TOKEN/,
    ],
    [new Response('{}', { status: 410 }), /answered 410/],
    [new Response('<html>'), /JSON/],
    [Response.json({ message: 'odd' }), /expected array/],
  ])) {
    t.mock.restoreAll();
    answer(t, { 'me/app/issues': response });
    await assert.rejects(read(root), { message });
  }
});

test('a key is used when there is one, and never shown', async t => {
  process.env['GITHUB_TOKEN'] = 'not-a-real-token';
  const root = checkout(t);
  const calls = answer(t, {});
  await assert.rejects(read(root), err => {
    assert.ok(err instanceof Error);
    assert.doesNotMatch(err.message, /not-a-real-token|Set GITHUB_TOKEN/);
    return true;
  });
  assert.equal(calls[0]?.authorization, 'Bearer not-a-real-token');

  t.mock.restoreAll();
  answer(t, { 'me/app/issues': new Response('{}', { status: 401 }) });
  await assert.rejects(read(root), { message: /refused the key in GITHUB_TOKEN/ });
});

test('finds the repository from the remotes, and nowhere else', async t => {
  for (const [remotes, expected] of /** @type {const} */ ([
    [{ origin: 'git@github.com:me/app.git' }, 'me/app'],
    [{ origin: 'ssh://git@github.com/me/app' }, 'me/app'],
    [{ origin: 'https://user:secret@github.com/me/a.b.git/' }, 'me/a.b'],
    [{ origin: 'https://github.com/me/.github.git' }, 'me/.github'],
    [{ origin: 'https://github.com/me/..a' }, 'me/..a'],
    [{ origin: 'https://github.com/fork/app', upstream: 'https://github.com/me/app' }, 'me/app'],
    [{ origin: 'https://tangled.org/me/app', github: 'https://github.com/me/app' }, 'me/app'],
  ])) {
    t.mock.restoreAll();
    const calls = answer(t, { [`${expected}/issues`]: [] });
    const { facts } = await read(checkout(t, remotes));
    assert.deepEqual(facts, []);
    assert.equal(calls.length, 1);
  }
  for (const [remotes, message] of /** @type {const} */ ([
    [{}, /No Git remote is on github\.com/],
    [{ origin: 'https://github.com.evil.example/me/app' }, /No Git remote/],
    [{ origin: 'https://evil.example/github.com/me/app' }, /No Git remote/],
    ...['../..', '../user', 'me/..', './app', 'me/.', 'me/..git', 'me/...git', 'me/../'].map(repository =>
      /** @type {const} */ ([{ origin: `https://github.com/${repository}` }, /No Git remote/])),
    [{ a: 'https://github.com/me/app', b: 'https://github.com/you/app' }, /Several Git remotes.*me\/app, you\/app/],
  ])) {
    await assert.rejects(read(checkout(t, remotes)), { code: 'ENOSOURCE', message });
  }
});

test('finds the remote of a partial clone too', async t => {
  const root = checkout(t);
  execFileSync('git', ['-C', root, 'config', 'remote.origin.promisor', 'true']);
  execFileSync('git', ['-C', root, 'config', 'remote.origin.partialclonefilter', 'blob:none']);
  assert.match(execFileSync('git', ['-C', root, 'remote', '-v'], { encoding: 'utf8' }), /\(fetch\) \[blob:none\]$/m);
  answer(t, { 'me/app/issues': [] });
  const { facts } = await read(root);
  assert.deepEqual(facts, []);
});

const blocked = { issue_dependencies_summary: { blocked_by: 1 } };

/**
 * @param {Snapshot} snapshot
 * @returns {Promise<{ready:string[],needsAttention:string[]}>}
 */
async function readiness (snapshot) {
  const project = await loadProject({ root: tmpdir(), only: [{ name: 'github', readSnapshot: async () => snapshot }] });
  const { needsAttention, ready } = computeReady(project);
  return { ready: ready.map(({ id }) => id), needsAttention: needsAttention.map(({ id }) => id) };
}

test('an issue that was only found as a blocker can be blocked itself', async t => {
  answer(t, {
    'me/app/issues': [issue(1, blocked)],
    'me/app/issues/1/dependencies/blocked_by': [issue(9, blocked, 'other/lib')],
    'other/lib/issues/9/dependencies/blocked_by': [issue(10, { sub_issues_summary: { total: 1, completed: 0 } }, 'other/lib')],
    'other/lib/issues/10/sub_issues': [issue(1, blocked)],
  });
  const snapshot = await read(checkout(t));
  assert.deepEqual(summary(snapshot), [
    'me/app#1 pending', 'other/lib#9 pending', 'other/lib#10 pending',
    '#1 depends-on other/lib#9', '#9 depends-on other/lib#10', '#10 contains me/app#1',
  ]);
  assert.equal(snapshot.coverage[0]?.state, 'complete');
  const { ready } = await readiness(snapshot);
  assert.deepEqual(ready, [], 'and a circle ends');
});

test('it asks when GitHub did not say what blocks a blocker', async t => {
  answer(t, {
    'me/app/issues': [issue(1, blocked)],
    'me/app/issues/1/dependencies/blocked_by': [issue(9, { issue_dependencies_summary: undefined, sub_issues_summary: undefined }, 'other/lib')],
    'other/lib/issues/9/dependencies/blocked_by': [issue(10, {}, 'other/lib')],
    'other/lib/issues/9/sub_issues': [],
  });
  const { ready } = await readiness(await read(checkout(t)));
  assert.deepEqual(ready, ['other/lib/#10']);
});

test('a long chain is cut short, and what is past it is not offered', async t => {
  /** @type {Record<string, object[]>} */
  const answers = { 'me/app/issues': [issue(1, blocked)] };
  for (let number = 1; number < 30; number++) {
    answers[`${number === 1 ? 'me/app' : 'other/lib'}/issues/${number}/dependencies/blocked_by`] = [issue(number + 1, blocked, 'other/lib')];
  }
  const calls = answer(t, answers);
  const snapshot = await read(checkout(t));
  assert.equal(calls.length, 12, 'the list, its own issue, and ten more');
  assert.deepEqual(snapshot.coverage.map(({ state, ...rest }) => [state, 'reason' in rest && rest.reason]), [
    ['partial', 'what blocks 1 of the issues found as blockers or sub-issues was not read'],
  ]);
  assert.deepEqual(await readiness(snapshot), { ready: [], needsAttention: ['other/lib/#12'] });
});

test('an open sub-issue that you may not see holds its parent back', async t => {
  for (const [parts, children, expected] of /** @type {const} */ ([
    [{ total: 2, completed: 1 }, [issue(7, { state: 'closed' })], []],
    // Everything is there, whatever GitHub counts as completed.
    [{ total: 1, completed: 0 }, [issue(7, { state: 'closed', state_reason: 'not_planned' })], ['me/app/#1']],
    // The one that is missing is done.
    [{ total: 2, completed: 1 }, [issue(3)], ['me/app/#3']],
  ])) {
    t.mock.restoreAll();
    answer(t, { 'me/app/issues': [issue(1, { sub_issues_summary: parts })], 'me/app/issues/1/sub_issues': [...children] });
    const { ready } = await readiness(await read(checkout(t)));
    assert.deepEqual(ready, expected);
  }
});

test('a refusal about one issue holds back that issue only', async t => {
  const parts = { sub_issues_summary: { total: 1, completed: 0 } };
  for (const status of [403, 404, 410, 451]) {
    const refused = new Response('{"message":"Resource not accessible"}', { status });
    /** @type {[Record<string, object[]|Response>, string][]} */
    const cases = [
      [{ 'me/app/issues/1/dependencies/blocked_by': [issue(9, blocked, 'x/y')], 'x/y/issues/9/dependencies/blocked_by': refused }, 'x/y#9'],
      [{ 'me/app/issues/1/dependencies/blocked_by': refused }, 'me/app#1'],
      [{ 'me/app/issues/1/dependencies/blocked_by': [issue(9, parts, 'x/y')], 'x/y/issues/9/sub_issues': refused }, 'x/y#9'],
    ];
    for (const [answers, reason] of cases) {
      t.mock.restoreAll();
      answer(t, { 'me/app/issues': [issue(1, blocked), issue(2)], ...answers });
      const snapshot = await read(checkout(t));
      const [coverage] = snapshot.coverage;
      assert.equal(coverage && 'reason' in coverage && coverage.reason, `GitHub refused to say what holds back ${reason} (${status}). Set GITHUB_TOKEN to read with your own access`);
      const { ready } = await readiness(snapshot);
      assert.deepEqual(ready, ['me/app/#2']);
    }
  }
  t.mock.restoreAll();
  answer(t, { 'me/app/issues': [1, 2, 3, 4, 5].map(number => issue(number, blocked)) });
  const { coverage: [coverage] } = await read(checkout(t));
  assert.match(String(coverage && 'reason' in coverage && coverage.reason), /me\/app#3 \(404\), and 2 more/);
});

test('what holds for the next request too stops the run', async t => {
  const root = checkout(t);
  for (const [response, message] of /** @type {const} */ ([
    [new Response('{}', { status: 401 }), /answered 401/],
    [new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }), /rate limit is used up/],
    [new Response('{}', { status: 429, headers: { 'retry-after': '30' } }), /slow down\. Try again in 30 seconds/],
    [new Response('{}', { status: 403, headers: { 'retry-after': '30' } }), /slow down/],
    [new Response('{"message":"You have exceeded a secondary rate limit"}', { status: 403 }), /slow down\. Try again in 60 seconds/],
    [new Response('{}', { status: 502 }), /answered 502/],
    [new Response('<html>'), /JSON/],
    [Response.json([issue(3, { repository_url: 'https://api.github.com/repos/me/..' })]), /repository_url/],
  ])) {
    t.mock.restoreAll();
    answer(t, { 'me/app/issues': [issue(1, blocked), issue(2)], 'me/app/issues/1/dependencies/blocked_by': response });
    await assert.rejects(read(root), { message });
  }
});

test('an issue that GitHub will not date is still there', async t => {
  answer(t, { 'me/app/issues': [issue(1, { state_reason: 'reopened' })], 'me/app/issues/1/events': new Response('{}', { status: 403 }) });
  const snapshot = await read(checkout(t));
  const { ready } = await readiness(snapshot);
  assert.deepEqual(ready, ['me/app/#1']);
  assert.match(JSON.stringify(snapshot.coverage), /"partial".*refused to say when these were opened again: me\/app#1 \(403\)/);
});

test('a count that GitHub left out is not zero', async t => {
  answer(t, { 'me/app/issues': [issue(1, { issue_dependencies_summary: undefined }), issue(2), issue(3, { pull_request: {}, sub_issues_summary: undefined })] });
  const { coverage } = await read(checkout(t));
  assert.match(JSON.stringify(coverage), /"partial".*did not say what blocks 1 of the issues/);
});

test('unseen blockers and sub-issues leave the comparison partial even with a successful response', async t => {
  answer(t, {
    'me/app/issues': [issue(1, blocked), issue(2, { sub_issues_summary: { total: 1, completed: 0 } }), issue(3)],
    'me/app/issues/1/dependencies/blocked_by': [],
    'me/app/issues/2/sub_issues': [],
  });
  const snapshot = await read(checkout(t));
  const { ready } = await readiness(snapshot);
  assert.deepEqual(ready, ['me/app/#3']);
  const [coverage] = snapshot.coverage;
  assert.ok(coverage?.state === 'partial', JSON.stringify(coverage));
  assert.match(coverage.reason, /me\/app#1/);
  assert.match(coverage.reason, /me\/app#2/);
});

test('a follow-up list that ends at the page limit cannot establish readiness', async t => {
  const parent = issue(1, { sub_issues_summary: { total: 1, completed: 0 } });
  const closed = Array.from({ length: 1000 }, (_, i) => issue(i + 10, { state: 'closed' }));
  answer(t, {
    'me/app/issues': [parent, issue(3)],
    'me/app/issues/1/sub_issues': [...closed, issue(4)],
  });
  const snapshot = await read(checkout(t));
  const { ready } = await readiness(snapshot);
  assert.deepEqual(ready, ['me/app/#3']);
  assert.match(JSON.stringify(snapshot.coverage), /"partial".*me\/app#1/);
});

test('missing or truncated event history leaves the reopening date uncertain', async t => {
  const events = Array.from({ length: 999 }, () => event('labeled', '2026-03-01'));
  answer(t, {
    'me/app/issues': [issue(1, { state_reason: 'reopened' }), issue(2, { state_reason: 'reopened' })],
    'me/app/issues/2/events': [],
    'me/app/issues/1/events': [event('reopened', '2026-01-01'), ...events, event('reopened', '2026-05-01')],
  });
  const snapshot = await read(checkout(t));
  const [coverage] = snapshot.coverage;
  assert.ok(coverage?.state === 'partial', JSON.stringify(coverage));
  assert.match(coverage.reason, /me\/app#1, me\/app#2/, 'issues stay in input order even if the second request finishes first');
  assert.deepEqual(snapshot.facts.map(fact => fact.kind === 'declaration' && fact.payload.reopened), ['2026-01-01', undefined]);
});

test('the epic label follows core readiness rules but other labels do not imply priority', async t => {
  answer(t, { 'me/app/issues': [issue(1, { labels: ['epic'] }), issue(2, { labels: ['high', 'bug'] })] });
  const root = checkout(t);
  const snapshot = await read(root);
  assert.deepEqual(await readiness(snapshot), { ready: ['me/app/#2'], needsAttention: ['me/app/#1'] });
  const { extensions } = await howProject({ root, only: [github] });
  assert.match(extensions[0]?.guidance?.covers.join(' ') ?? '', /epic/);
});

test('repeated issues cannot silently replace a row or hide a missing blocker during paging', async t => {
  const root = checkout(t);
  answer(t, { 'me/app/issues': [...many(100), issue(100, { title: 'Changed' })] });
  await assert.rejects(read(root), /me\/app#100.*more than once/);
  t.mock.restoreAll();
  answer(t, {
    'me/app/issues': [issue(1, { issue_dependencies_summary: { blocked_by: 2 } })],
    'me/app/issues/1/dependencies/blocked_by': [issue(2), issue(2)],
  });
  await assert.rejects(read(root), /me\/app#2.*more than once/);
});

test('a bare issue number in Git always refers to this repository, even when only a foreign blocker is open', async t => {
  const root = checkout(t);
  answer(t, {
    'me/app/issues': [issue(1, { issue_dependencies_summary: { blocked_by: 2 } }), issue(2)],
    'me/app/issues/1/dependencies/blocked_by': [issue(9, {}, 'other/lib'), issue(2, {}, 'other/lib')],
  });
  const commit = (/** @type {string} */ message) => {
    execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', message]);
    execFileSync('git', ['-C', root, 'update-ref', 'refs/remotes/origin/main', 'HEAD']);
  };
  const load = () => loadProject({ root, only: [github, 'git'] });
  commit('Fixes #9');
  const unmatched = await load();
  const first = reconcileProject(unmatched);
  assert.deepEqual(first.compared, ['git']);
  assert.deepEqual(first.disagreements, []);
  commit('Fixes #2, other/lib#9');
  const matched = await load();
  const second = reconcileProject(matched);
  assert.deepEqual(second.disagreements.map(({ id }) => id).toSorted(), ['me/app/#2', 'other/lib/#9']);
  assert.deepEqual(computeReady(matched), computeReady(unmatched));
});

test('the last page failing cannot turn the first page into a complete backlog', async t => {
  const root = checkout(t);
  const options = { root, only: [github] };
  const fetch = t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url) => {
    if (new URL(url).searchParams.get('page') === '1') {
      return Response.json([issue(1)], { headers: { link: '<https://api.github.com/x>; rel="next"' } });
    }
    return new Response('{}', { status: 503 });
  });
  await howProject(options);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(loadProject(options), { code: 'EREAD', message: /503/ });
  await assert.rejects(lintProject(options), { code: 'EREAD', message: /503/ });
  await assert.rejects(howProject({ ...options, coverage: true }), { code: 'EREAD', message: /503/ });
  assert.equal(fetch.mock.callCount(), 6);
});
