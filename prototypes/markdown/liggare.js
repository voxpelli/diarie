import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

function reminder (row) {
  if (!Number.isSafeInteger(row?.todo_id) || row.todo_id < 1 ||
      typeof row.file_path !== 'string' || !row.file_path.trim() ||
      !Number.isSafeInteger(row.line) || row.line < 1 ||
      typeof row.comment !== 'string' || typeof row.term !== 'string' ||
      (row.condition_raw !== null && typeof row.condition_raw !== 'string') ||
      row.is_expired !== 1 || row.is_resolved !== 0) {
    throw new Error('Invalid due_todos entry');
  }
  return {
    id: row.todo_id,
    term: row.term,
    title: row.comment,
    condition: row.condition_raw,
    source: { file: row.file_path, line: row.line },
  };
}

export async function readDue (client) {
  const due = [];
  const ids = new Set();
  let total;
  do {
    const result = await client.callTool({
      name: 'due_todos',
      arguments: { limit: 50, offset: due.length },
    });
    if (result.isError) throw new Error(result.content?.[0]?.text || 'due_todos failed');
    const page = result.structuredContent;
    if (!Array.isArray(page?.entries) || page.entries.length !== page.returned ||
        !Number.isSafeInteger(page.total) || page.total < due.length + page.returned ||
        page.truncated !== (due.length + page.returned < page.total) ||
        (page.truncated && !page.returned)) {
      throw new Error('Incomplete or invalid due_todos page');
    }
    total ??= page.total;
    if (total !== page.total) throw new Error('Liggare result count changed during paging');
    for (const row of page.entries) {
      const item = reminder(row);
      if (ids.has(item.id)) throw new Error('Repeated Liggare ID during paging');
      ids.add(item.id);
      due.push(item);
    }
  } while (due.length < total);
  return due;
}

export async function readLiggare (root) {
  const cwd = resolve(root);
  const ledger = resolve(cwd, process.env.LIGGARE_LEDGER || '.liggare/ledger.sqlite');
  const info = await stat(ledger);
  if (!info.isFile() || !info.size) throw new Error(`Expected an existing ledger at ${ledger}`);

  const client = new Client({ name: 'diarie-markdown', version: '0.0.0' });
  const transport = new StdioClientTransport({
    command: 'liggare-mcp',
    cwd,
    env: { LIGGARE_LEDGER: ledger, LIGGARE_ENABLE_SCAN: '0', LIGGARE_EXPERIMENTAL_WRITES: '0' },
    stderr: 'ignore',
  });
  try {
    await client.connect(transport);
    return await readDue(client);
  } finally {
    await client.close();
  }
}
