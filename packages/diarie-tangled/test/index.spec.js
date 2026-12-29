/**
 * Real Git remotes, and a Tangled that answers from a list of tickets.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import tangled from 'diarie-tangled';
import { checkExtension } from 'diarie/extensions/testing';

/** @import { TestContext } from 'node:test' */
/** @import { Snapshot } from 'diarie/extensions' */

const DID = 'did:plc:abcdefghijklmnopqrstuvwx';
const HOME = `https://knot.example.com/${DID}/info/refs?service=git-upload-pack`;

/**
 * @param {TestContext} t
 * @param {Record<string, string>} [remotes]
 * @returns {string}
 */
function checkout (t, remotes) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-tangled-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  execFileSync('git', ['init', '--quiet', root]);
  for (const [name, url] of Object.entries(remotes ?? { origin: 'git@tangled.org:me.example/app' })) {
    execFileSync('git', ['-C', root, 'remote', 'add', name, url]);
  }
  return root;
}

/**
 * @param {string} key
 * @param {object} [overrides]
 * @returns {object}
 */
function ticket (key, overrides) {
  return {
    uri: `at://${DID}/org.tangled.track.ticket/${key}`,
    cid: 'bafy',
    value: {
      $type: 'org.tangled.track.ticket',
      title: { $type: 'org.tangled.markup.markdown#inline', text: `Issue ${key}` },
      state: 'open',
      createdAt: '2026-05-05T10:00:00Z',
      ...overrides,
    },
  };
}

/**
 * @param {number} length
 * @returns {object[]}
 */
function many (length) {
  return Array.from({ length }, (_, index) => ticket(String(index + 1)));
}

/**
 * @param {TestContext} t
 * @param {object[]|Response} tickets
 * @param {string|undefined} [location] Where the project is said to live.
 * @param {{failsFromEnd?:boolean,ignoresReverse?:boolean,fromEnd?:object[]}} [knot]
 * @returns {string[]} What was asked for.
 */
function answer (t, tickets, location = HOME, { failsFromEnd, fromEnd, ignoresReverse } = {}) {
  /** @type {string[]} */
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ url, /** @type {RequestInit} */ { signal }) => {
    signal?.throwIfAborted();
    calls.push(url);
    const { hostname, searchParams } = new URL(url);
    if (hostname === 'tangled.org') {
      return location ? new Response(undefined, { status: 307, headers: { location } }) : new Response('', { status: 404 });
    }
    assert.equal(hostname, 'knot.example.com');
    assert.equal(searchParams.get('repo'), DID);
    if (tickets instanceof Response) return tickets.clone();
    const start = Number(searchParams.get('cursor') ?? 0);
    const reverse = searchParams.has('reverse') && !ignoresReverse;
    if (reverse && failsFromEnd) return new Response('', { status: 503 });
    const records = (reverse ? (fromEnd ?? tickets.toReversed()) : tickets).slice(start, start + 100);
    // As a real knot does it: a short page ends the list, with a cursor of null.
    const cursor = records.length === 100 ? `"${start + 100}"` : 'null';
    return new Response(`{"cursor":${cursor},"records":${JSON.stringify(records)}}`);
  });
  return calls;
}

/**
 * @param {string} root
 * @returns {Promise<Snapshot>}
 */
function read (root) {
  return tangled.readSnapshot({ root });
}

test('keeps to the extension contract', async t => {
  answer(t, [ticket('1')]);
  assert.deepEqual(await checkExtension(tangled, { root: checkout(t) }), []);
});

test('open issues are tasks, and nothing else is', async t => {
  answer(t, [
    ticket('3lzq4w5qk2c2a'), ticket('12'), ticket('3', { state: 'closed' }), ticket('4', { state: 'completed' }),
    ticket('5', { targetBranch: 'main' }),
  ]);
  const { coverage, facts } = await read(checkout(t));
  assert.deepEqual(facts, [['3lzq4w5qk2c2a', '3lzq4w5qk2c2a'], ['12', '#12']].map(([key, id]) => ({
    kind: 'declaration',
    entity: 'task',
    key: { namespace: 'me.example/app', id },
    payload: { title: `Issue ${key}`, status: 'pending', type: 'task' },
    at: { url: `https://tangled.org/me.example/app/issues/${key}` },
  })));
  assert.equal(coverage[0]?.state, 'complete');
});

test('reads every page, and says when it stopped', async t => {
  const root = checkout(t);
  for (const [length, state] of /** @type {const} */ ([[0, 'complete'], [100, 'complete'], [101, 'complete'], [250, 'complete'], [1000, 'complete'], [5000, 'partial'], [5001, 'partial']])) {
    t.mock.restoreAll();
    answer(t, many(length));
    const { coverage, facts } = await read(root);
    assert.deepEqual([facts.length, coverage[0]?.state], [Math.min(length, 5000), state]);
    // Each one once and in the order of the list, although it is read from both ends.
    if (state === 'complete') {
      assert.deepEqual(facts.map(fact => 'key' in fact && fact.key.id), Array.from({ length }, (_, index) => `#${index + 1}`));
    }
  }
});

test('reading from both ends never hides that something is missing', async t => {
  const root = checkout(t);
  // A server that ignores `reverse` gives the first page again, which is not the two ends meeting.
  for (const [length, count, state] of /** @type {const} */ ([[1000, 1000, 'complete'], [3000, 2500, 'partial']])) {
    t.mock.restoreAll();
    answer(t, many(length), HOME, { ignoresReverse: true });
    const { coverage, facts } = await read(root);
    assert.deepEqual([facts.length, coverage[0]?.state], [count, state]);
    if (coverage[0]?.state === 'partial') {
      assert.match(coverage[0].reason, /2500/);
      assert.doesNotMatch(coverage[0].reason, /more.*5000/);
    }
  }
  t.mock.restoreAll();
  answer(t, many(1000), HOME, { failsFromEnd: true });
  await assert.rejects(read(root), { message: /answered 503/ });
});

test('what cannot be read is an error, never an empty answer', async t => {
  const root = checkout(t);
  for (const [tickets, location, message] of /** @type {const} */ ([
    [[], '', /no project me\.example\/app, or it is private/],
    [[], 'https://tangled.org/login', /answered 307/],
    [[], `http://knot.example.com/${DID}/info/refs`, /answered 307/],
    [[], `https://localhost/${DID}/info/refs`, /answered 307/],
    ...['127.0.0.1', '127.1', '0x7f.1', '10.0.0.1', '169.254.169.254', '[::1]', 'router.local', 'x.LOCALHOST', 'metadata.google.internal'].map(host =>
      /** @type {const} */ ([[], `https://${host}/${DID}/info/refs`, /answered 307 .* without naming a public server/])),
    [new Response('', { status: 503 }), HOME, /knot\.example\.com answered 503/],
    [Response.json({}), HOME, /expected array/],
    [[ticket('1', { state: 'odd' })], HOME, /"open"/],
  ])) {
    t.mock.restoreAll();
    answer(t, tickets instanceof Response ? tickets : [...tickets], location);
    await assert.rejects(read(root), { message });
  }
});

test('finds the project from the remotes, and nowhere else', async t => {
  for (const [remotes, expected] of /** @type {const} */ ([
    [{ origin: 'https://tangled.org/me.example/app' }, 'me.example/app'],
    [{ origin: 'https://tangled.sh/me.example/app.git' }, 'me.example/app'],
    [{ origin: `git@tangled.org:${DID}` }, DID],
    [{ origin: `ssh://git@tangled.org/${DID}/app` }, `${DID}/app`],
    [{ origin: 'https://github.com/me/app', tangled: 'git@tangled.org:me.example/app' }, 'me.example/app'],
  ])) {
    t.mock.restoreAll();
    const calls = answer(t, []);
    await read(checkout(t, remotes));
    assert.equal(calls[0], `https://tangled.org/${expected}/info/refs?service=git-upload-pack`);
    assert.equal(calls.length, 2);
  }
  for (const [remotes, message] of /** @type {const} */ ([
    [{}, /No Git remote is on tangled\.org/],
    [{ origin: 'https://tangled.org.evil.example/me/app' }, /No Git remote/],
    ...['../..', '../app', 'me/..', './app', 'me/.', 'me/...git', `${DID}/..`].map(project =>
      /** @type {const} */ ([{ origin: `https://tangled.org/${project}` }, /No Git remote/])),
    [{ a: 'https://tangled.org/me/app', b: 'https://tangled.org/you/app' }, /Several Git remotes.*me\/app, you\/app/],
  ])) {
    await assert.rejects(read(checkout(t, remotes)), { code: 'ENOSOURCE', message });
  }
});

test('finds the remote of a partial clone too', async t => {
  const root = checkout(t);
  execFileSync('git', ['-C', root, 'config', 'remote.origin.promisor', 'true']);
  execFileSync('git', ['-C', root, 'config', 'remote.origin.partialclonefilter', 'blob:none']);
  assert.match(execFileSync('git', ['-C', root, 'remote', '-v'], { encoding: 'utf8' }), /\(fetch\) \[blob:none\]$/m);
  answer(t, []);
  const { facts } = await read(root);
  assert.deepEqual(facts, []);
});

test('an empty reverse response cannot end the forward read', async t => {
  answer(t, many(400), HOME, { fromEnd: [] });
  const { coverage, facts } = await read(checkout(t));
  assert.deepEqual([facts.length, coverage[0]?.state], [400, 'complete']);
});

test('rejects repeated records within one direction and conflicting versions at the overlap', async t => {
  const root = checkout(t);
  answer(t, [...many(100), ticket('1')], HOME, { ignoresReverse: true });
  await assert.rejects(read(root), /more than once/);
  t.mock.restoreAll();
  answer(t, many(101), HOME, { fromEnd: [ticket('101', { state: 'closed' }), ticket('100')] });
  await assert.rejects(read(root), /changed/);
});
