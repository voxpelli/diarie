/**
 * The real client against a `liggare-mcp` that behaves in different ways.
 */

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';

import { loadProject } from 'diarie';
import liggare from 'diarie-liggare';
import { checkExtension } from 'diarie/extensions/testing';

/** @import { ContributorContext } from 'diarie/extensions' */
/** @import { TestContext } from 'node:test' */

const { PATH } = process.env;

/**
 * A project with a ledger, and a server on PATH that answers `list_todos` with the given code.
 *
 * @param {TestContext} t
 * @param {string} onCall
 * @returns {string}
 */
function project (t, onCall) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'diarie-liggare-server-')));
  mkdirSync(join(root, '.liggare'));
  writeFileSync(join(root, '.liggare', 'ledger.sqlite'), 'not empty');
  mkdirSync(join(root, 'lib'));
  writeFileSync(join(root, 'lib', 'a.js'), '\n\n\n// TODO: Remove\n');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'package.json'), '{"type":"module"}');
  writeFileSync(join(root, 'bin', 'liggare-mcp'), `#!${process.execPath}
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { createInterface } from 'node:readline';
    writeFileSync(${JSON.stringify(join(root, 'pid'))}, String(process.pid));
    const entry = {
      todo_id: 1, file_path: 'lib/a.js', line: 4, term: 'TODO', comment: 'Remove', condition_raw: null, sub_tags: '{}', is_expired: 1, is_resolved: 0,
    };
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method, params } = JSON.parse(line);
      const reply = result => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
      if (method === 'initialize') {
        reply({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } });
      } else if (method === 'tools/call') {
        ${onCall}
      }
    }
  `, { mode: 0o755 });
  process.env['PATH'] = `${join(root, 'bin')}${delimiter}${PATH}`;
  t.after(() => {
    process.env['PATH'] = PATH;
    rmSync(root, { force: true, recursive: true });
  });
  return root;
}

const answer = 'reply({ content: [], structuredContent: { total: 1, returned: 1, truncated: false, entries: [entry] } });';

/**
 * @param {string} root
 * @returns {ContributorContext}
 */
const asked = root => ({ root, facts: [], items: [], tasks: [], signal: new AbortController().signal });

test('liggare keeps to the extension contract', async t => {
  assert.deepEqual(await checkExtension(liggare, { root: project(t, answer) }), []);
});

test('a FIXME and a due TODO are work, and the rest are reminders', async t => {
  const rows = [
    ['FIXME', 0, 0], ['TODO', 1, 0], ['TODO', 0, 0], ['XXX', 0, 0], ['fixme', 0, 0], ['FIXME', 0, 1],
  ].map(([term, expired, resolved], index) => `{ ...entry, todo_id: ${index + 1}, comment: '${index + 1}', term: '${term}', is_expired: ${expired}, is_resolved: ${resolved} }`);
  const root = project(t, `
    const entries = [${rows.join(', ')}].map(row => ({ ...row, file_path: join(import.meta.dirname, '..', 'lib', 'a.js') }));
    reply({ content: [], structuredContent: { total: entries.length, returned: entries.length, truncated: false, entries } });
  `);
  const { facts } = await liggare.readSnapshot({ root });
  const { reminders } = await liggare.contribute(asked(root));
  assert.deepEqual(facts.map(fact => fact.kind === 'observation' && fact.role === 'checklist' && fact.payload.title), ['1', '2', '5']);
  assert.deepEqual(reminders?.map(({ title }) => title), ['3', '4']);
  assert.deepEqual([facts[0]?.at, reminders?.[0]?.source.file], [{ file: join('lib', 'a.js'), start: 4, end: 4, unit: 'line' }, join('lib', 'a.js')]);
});

test('candidates preserve the ledger condition even when it has not fired for a FIXME', async t => {
  const root = project(t, `
    const entries = [
      { ...entry, condition_raw: '+typescript' },
      { ...entry, todo_id: 2, term: 'XXX', condition_raw: '2020-01-01' },
      { ...entry, todo_id: 3, term: 'FIXME', condition_raw: '>9.0.0', is_expired: 0 },
    ];
    reply({ content: [], structuredContent: { total: 3, returned: 3, truncated: false, entries } });
  `);
  const { contributions, items } = await loadProject({ root, only: ['liggare'] });
  assert.deepEqual(items.map(item => [item.title, item.annotation, item.headings[1]]), [
    ['Remove', 'TODO [+typescript]', 'Due'],
    ['Remove', 'XXX [2020-01-01]', 'Due'],
    ['Remove', 'FIXME [>9.0.0]', 'FIXME'],
  ]);
  assert.deepEqual(contributions[0]?.reminders, []);
});

test('a server that dies midway is an error, never an empty answer', async t => {
  const root = project(t, 'process.exit(0);');
  await assert.rejects(liggare.contribute(asked(root)), { code: 'ELIGGARE', message: /Connection closed/ });
  await assert.rejects(liggare.readSnapshot({ root }), { code: 'EREAD' });
});

test('a server that hangs is stopped as soon as Diarie gives up', async t => {
  // Ignores both ways of being asked to stop.
  const root = project(t, "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);");
  const controller = new AbortController();
  const answered = liggare.contribute({ ...asked(root), signal: controller.signal });
  answered.catch(() => {});
  let pid = 0;
  while (!pid) {
    await delay(20);
    try { pid = Number(readFileSync(join(root, 'pid'), 'utf8')); } catch {}
  }
  await delay(200);
  assert.ok(process.kill(pid, 0));
  const start = performance.now();
  controller.abort();
  await assert.rejects(answered, { code: 'ELIGGARE' });
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.ok(performance.now() - start < 1500, 'it waited for the server to end by itself');
});

test('a server that ended, but left its output open, does not take Diarie down', async t => {
  const root = project(t, `
    const { spawn } = await import('node:child_process');
    spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: ['ignore', 'inherit', 'ignore'] });
    process.exit(0);
  `);
  const controller = new AbortController();
  const answered = liggare.contribute({ ...asked(root), signal: controller.signal });
  answered.catch(() => {});
  for (let ended = false; !ended;) {
    await delay(20);
    try {
      process.kill(Number(readFileSync(join(root, 'pid'), 'utf8')), 0);
    } catch (err) {
      ended = err instanceof Error && 'code' in err && err.code === 'ESRCH';
    }
  }
  // What the listener throws would be an uncaught exception, which fails the test.
  controller.abort();
  await assert.rejects(answered, { code: 'ELIGGARE' });
});

test('a missing ledger or server names itself', async t => {
  const root = project(t, answer);
  await assert.rejects(liggare.contribute(asked(join(root, 'bin'))), { code: 'ELIGGARE', message: /ledger\.sqlite/ });
  process.env['PATH'] = root;
  await assert.rejects(liggare.contribute(asked(root)), { code: 'ELIGGARE', message: /liggare-mcp/ });
});

test('one project read partitions one ledger listing even if a TODO changes between reads', async t => {
  const root = project(t, `
    const { appendFileSync, readFileSync } = await import('node:fs');
    const log = join(import.meta.dirname, '..', 'calls');
    appendFileSync(log, 'x');
    entry.is_expired = readFileSync(log, 'utf8').length % 2;
    ${answer}
  `);
  const results = [];
  for (let index = 0; index < 2; index++) {
    const { contributions, items } = await loadProject({ root, only: ['liggare'] });
    assert.equal(contributions[0]?.error, undefined);
    results.push([items.length, contributions[0]?.reminders?.length]);
  }
  assert.deepEqual(results, [[1, 0], [0, 1]]);
  assert.equal(readFileSync(join(root, 'calls'), 'utf8'), 'xx');
});

test('overlapping loads of the same ledger keep their own checklist and reminders', async t => {
  const root = project(t, `
    entry.comment = String(process.pid);
    const entries = [entry, { ...entry, todo_id: 2, is_expired: 0 }];
    reply({ content: [], structuredContent: { total: 2, returned: 2, truncated: false, entries } });
  `);
  const load = () => loadProject({ root, only: ['liggare'] });
  const projects = await Promise.all([load(), load()]);
  const servers = new Set();
  for (const { contributions, items } of projects) {
    const title = items[0]?.title;
    assert.ok(title);
    assert.equal(contributions[0]?.reminders?.[0]?.title, title);
    servers.add(title);
  }
  assert.equal(servers.size, 2);
});

test('recorded tags stay visible without assigning work to a mention or a package name', async t => {
  /** @type {typeof import('./fixtures/recorded-tags.json')} */
  const examples = JSON.parse(readFileSync(new URL('fixtures/recorded-tags.json', import.meta.url), 'utf8'));
  for (const variant of /** @type {const} */ (['main', 'pr8'])) {
    const rows = examples.map(({ condition, term, [variant]: observed }, index) => ({
      todo_id: index + 1,
      line: index + 1,
      term,
      comment: observed.comment,
      condition_raw: condition,
      sub_tags: JSON.stringify(observed.subTags),
      is_expired: index === 0 ? 1 : 0,
    }));
    const root = project(t, `
      const entries = ${JSON.stringify(rows)}.map(row => ({ ...entry, ...row }));
      reply({ content: [], structuredContent: { total: entries.length, returned: entries.length, truncated: false, entries } });
    `);
    const { contributions, items, tasks } = await loadProject({ root, only: ['liggare'] });
    const reminders = contributions[0]?.reminders ?? [];
    assert.deepEqual(tasks, []);
    assert.deepEqual(items.map(item => item.source.line), [1, 3]);
    assert.deepEqual(reminders.map(item => item.source.line), [2, 4]);
    for (const item of [...items, ...reminders]) {
      assert.ok(item.source.line);
      assert.equal(item.title, examples[item.source.line - 1]?.[variant].comment);
      assert.equal('assignee' in item, false);
    }
    assert.equal(items[0]?.annotation, variant === 'main'
      ? 'TODO(billing) [2020-01-01] (ledger tags @daisy !p1 #payments)'
      : 'TODO(billing) [2020-01-01]');
    assert.equal(items[1]?.annotation, variant === 'main' ? 'FIXME (ledger tags @voxpelli #241)' : undefined);
    assert.equal(reminders[0]?.annotation, variant === 'main' ? 'TODO [2099-01-01] (ledger tags @jo)' : 'TODO [2099-01-01]');
    assert.equal(reminders[1]?.annotation, undefined);
  }
});

test('the MCP server can see a live change but cannot initialise or update the database', async t => {
  const root = project(t, `
    const { DatabaseSync } = await import('node:sqlite');
    const { default: assert } = await import('node:assert/strict');
    assert.equal(process.env.LIGGARE_ENABLE_SCAN, '0');
    assert.equal(process.env.LIGGARE_EXPERIMENTAL_WRITES, '0');
    assert.equal(params.name, 'list_todos');
    const db = new DatabaseSync(process.env.LIGGARE_LEDGER);
    entry.comment = db.prepare('SELECT message FROM notes').get().message;
    assert.throws(() => db.exec('CREATE TABLE todos (title TEXT)'), /readonly/);
    db.close();
    ${answer}
  `);
  const ledger = join(root, 'test #1 & 100%.sqlite');
  const db = new DatabaseSync(ledger);
  const old = process.env['LIGGARE_LEDGER'];
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE notes(message); INSERT INTO notes VALUES('Repair')");
    const before = readFileSync(ledger);
    process.env['LIGGARE_LEDGER'] = ledger;
    const reading = liggare.readSnapshot({ root });
    process.env['LIGGARE_LEDGER'] = 'another.sqlite';
    const snapshot = await reading;
    assert.equal(snapshot.scope, ledger);
    assert.equal(snapshot.coverage[0]?.scope, ledger);
    assert.equal(snapshot.facts[0]?.kind, 'observation');
    assert.equal(snapshot.facts[0].payload.title, 'Repair');
    assert.deepEqual(readFileSync(ledger), before);
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'todos'").get(), undefined);
  } finally {
    db.close();
    if (old === undefined) delete process.env['LIGGARE_LEDGER'];
    else process.env['LIGGARE_LEDGER'] = old;
  }
});

test('rejects a server that created a different ledger in its working directory', async t => {
  const root = project(t, `
    writeFileSync('wrong.sqlite', 'wrong file');
    reply({ content: [], structuredContent: { total: 0, returned: 0, truncated: false, entries: [] } });
  `);
  await assert.rejects(loadProject({ root, only: ['liggare'] }), { code: 'EREAD', message: /read-only/ });
});

test('a failed tool explains why the ledger could not be opened', async t => {
  const root = project(t, "reply({ isError: true, content: [{ type: 'text', text: 'attempt to write a readonly database' }] });");
  await assert.rejects(loadProject({ root, only: ['liggare'] }), {
    code: 'EREAD', message: /ledger\.sqlite.*list_todos failed: attempt to write a readonly database/,
  });
});
