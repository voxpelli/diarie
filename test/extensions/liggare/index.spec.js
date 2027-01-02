import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { loadProject } from 'diarie';
import { readEntries } from 'diarie-liggare';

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
    sub_tags: '{}',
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

test('reads every comment and advances by the number returned', async () => {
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
  const { entries: rows } = await readEntries(client);
  assert.deepEqual(calls, [
    { name: 'list_todos', arguments: { limit: 1000, offset: 0 } },
    { name: 'list_todos', arguments: { limit: 1000, offset: 1 } },
  ]);
  assert.deepEqual(rows.map(row => row.id), [1, 2]);
  assert.deepEqual(rows[0]?.source, { file: 'lib/reader.js', line: 42 });
  assert.equal(rows[0]?.condition, '2020-01-01');
});

test('distinguishes empty results from errors and incomplete pages', async () => {
  const { entries } = await readEntries({ callTool: async () => page([], 0, false) });
  assert.deepEqual(entries, []);
  for (const result of [
    { isError: true, content: [{ type: 'text', text: 'Unavailable' }] },
    page([], 1, true),
    page([entry(1), entry(1)], 2, false),
    page([entry(1)], 2, false),
    page([{ ...entry(1), sub_tags: '{' }], 1, false),
    page([{ ...entry(1), sub_tags: '{"scope":1}' }], 1, false),
  ]) {
    await assert.rejects(readEntries({ callTool: async () => result }));
  }
});

test('leaves out what is resolved, and names a comment without text by its term', async () => {
  const { entries } = await readEntries({
    callTool: async () => page([{ ...entry(1), is_resolved: 1 }, { ...entry(2), comment: '', term: 'FIXME', is_expired: 0 }], 2, false),
  });
  assert.deepEqual(entries.map(({ id, isDue, title }) => [id, title, isDue]), [[2, 'FIXME', false]]);
});

test('a capped posting preserves observations but marks coverage partial', async () => {
  const result = await readEntries({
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
  assert.equal(result.entries.length, 1);
});

test('a missing Liggare ledger is ENOSOURCE', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-liggare-missing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  await assert.rejects(
    loadProject({ root, only: ['liggare'] }),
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
    loadProject({ root, only: ['liggare'] }),
    { code: 'EREAD' }
  );
});
