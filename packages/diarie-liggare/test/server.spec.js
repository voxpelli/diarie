/**
 * The real client against a `liggare-mcp` that behaves in different ways.
 */

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import liggare from 'diarie-liggare';
import { checkExtension } from 'diarie/extensions/testing';

/** @import { TestContext } from 'node:test' */

const { PATH } = process.env;

/**
 * A project with a ledger, and a server on PATH that answers `due_todos` with the given code.
 *
 * @param {TestContext} t
 * @param {string} onCall
 * @returns {string}
 */
function project (t, onCall) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-liggare-server-'));
  mkdirSync(join(root, '.liggare'));
  writeFileSync(join(root, '.liggare', 'ledger.sqlite'), 'not empty');
  mkdirSync(join(root, 'lib'));
  writeFileSync(join(root, 'lib', 'a.js'), '\n\n\n// TODO: Remove\n');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'package.json'), '{"type":"module"}');
  writeFileSync(join(root, 'bin', 'liggare-mcp'), `#!${process.execPath}
    import { writeFileSync } from 'node:fs';
    import { createInterface } from 'node:readline';
    writeFileSync(${JSON.stringify(join(root, 'pid'))}, String(process.pid));
    const entry = {
      todo_id: 1, file_path: 'lib/a.js', line: 4, term: 'TODO', comment: 'Remove', condition_raw: null, is_expired: 1, is_resolved: 0,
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

test('liggare keeps to the extension contract', async t => {
  assert.deepEqual(await checkExtension(liggare, { root: project(t, answer) }), []);
});

test('a server that dies midway is an error, never an empty answer', async t => {
  const root = project(t, 'process.exit(0);');
  await assert.rejects(liggare.contribute({ root }), { code: 'ELIGGARE', message: /Connection closed/ });
  await assert.rejects(liggare.readSnapshot({ root, source: 'liggare' }), { code: 'EREAD' });
});

test('a server that hangs is stopped as soon as Diarie gives up', async t => {
  // Ignores both ways of being asked to stop.
  const root = project(t, "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);");
  const controller = new AbortController();
  const answered = liggare.contribute({ root, signal: controller.signal });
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

test('a missing ledger or server names itself', async t => {
  const root = project(t, answer);
  await assert.rejects(liggare.contribute({ root: join(root, 'bin') }), { code: 'ELIGGARE', message: /ledger\.sqlite/ });
  process.env['PATH'] = root;
  await assert.rejects(liggare.contribute({ root }), { code: 'ELIGGARE', message: /liggare-mcp/ });
});
