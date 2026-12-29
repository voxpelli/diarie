import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { loadProject } from 'diarie';
import { readDue, readDueResult } from 'diarie-liggare';

/**
 * @param {number} id
 * @returns {Record<string, unknown>}
 */
function entry (id) {
  return {
    todo_id: id,
    file_path: 'lib/reader.js',
    line: 42,
    term: 'TODO',
    condition_raw: '2020-01-01',
    comment: 'Remove the legacy reader',
    is_expired: 1,
    is_resolved: 0,
  };
}

/**
 * @param {unknown[]} entries
 * @param {number} total
 * @param {boolean} truncated
 * @returns {{structuredContent:{entries:unknown[],total:number,returned:number,truncated:boolean}}}
 */
function page (entries, total, truncated) {
  return { structuredContent: { entries, total, returned: entries.length, truncated } };
}

test('reads only due_todos and advances by the number returned', async () => {
  /** @type {unknown[]} */
  const calls = [];
  const client = {
    /**
     * @param {unknown} request
     * @returns {Promise<ReturnType<typeof page>>}
     */
    async callTool (request) {
      calls.push(request);
      return calls.length === 1 ? page([entry(1)], 2, true) : page([entry(2)], 2, false);
    },
  };
  const rows = await readDue(client);
  assert.deepEqual(calls, [
    { name: 'due_todos', arguments: { limit: 50, offset: 0 } },
    { name: 'due_todos', arguments: { limit: 50, offset: 1 } },
  ]);
  assert.deepEqual(rows.map(row => row.id), [1, 2]);
  assert.deepEqual(rows[0]?.source, { file: 'lib/reader.js', line: 42 });
  assert.equal(rows[0]?.condition, '2020-01-01');
});

test('distinguishes empty results from errors and incomplete pages', async () => {
  assert.deepEqual(await readDue({ callTool: async () => page([], 0, false) }), []);
  for (const result of [
    { isError: true, content: [{ type: 'text', text: 'Unavailable' }] },
    page([], 1, true),
    page([entry(1), entry(1)], 2, false),
    page([{ ...entry(1), is_resolved: 1 }], 1, false),
    page([entry(1)], 2, false),
  ]) {
    await assert.rejects(readDue({ callTool: async () => result }));
  }
});

test('a capped posting preserves observations but marks coverage partial', async () => {
  const result = await readDueResult({
    callTool: async () => ({
      structuredContent: {
        entries: [entry(1)],
        total: 1,
        returned: 1,
        truncated: false,
        capped: true,
      },
    }),
  });
  assert.equal(result.coverage, 'partial');
  assert.equal(result.reminders.length, 1);
});

test('an explicitly selected missing Liggare source is ENOSOURCE', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-liggare-missing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  await assert.rejects(
    loadProject({ root, sources: ['liggare'], extensions: [] }),
    { code: 'ENOSOURCE' }
  );
});

test('a missing liggare-mcp is EREAD, because the ledger itself is there', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-liggare-binary-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.liggare'));
  writeFileSync(join(root, '.liggare', 'ledger.sqlite'), 'not empty');
  const { PATH } = process.env;
  t.after(() => { process.env['PATH'] = PATH; });
  process.env['PATH'] = root;

  await assert.rejects(
    loadProject({ root, sources: ['liggare'], extensions: [] }),
    { code: 'EREAD' }
  );
});
