import { stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { isErrorWithCode } from '@voxpelli/typed-utils';
import { nativeId, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { ContributorPlugin, Coverage, Snapshot, SourcePlugin } from 'diarie/extensions' */

/** @typedef {{id:number,title:string,term:string,condition:string|null,source:{file:string,line:number}}} Reminder */

const duePage = z.object({
  total: z.int().nonnegative(),
  returned: z.int().nonnegative(),
  truncated: z.boolean(),
  capped: z.boolean().optional(),
  entries: z.array(z.object({
    todo_id: z.int().positive(),
    file_path: z.string().min(1),
    line: z.int().positive(),
    term: z.string(),
    comment: z.string(),
    condition_raw: z.string().nullable(),
    is_expired: z.literal(1),
    is_resolved: z.literal(0),
  })),
});

/**
 * @param {z.infer<typeof duePage>['entries'][number]} row
 * @returns {Reminder}
 */
function reminder (row) {
  return {
    id: row.todo_id,
    term: row.term,
    title: row.comment,
    condition: row.condition_raw,
    source: { file: row.file_path, line: row.line },
  };
}

/**
 * @typedef {{name:'due_todos',arguments:{limit:number,offset:number}}} DueRequest
 * @param {{callTool:(request: DueRequest) => Promise<unknown>}} client
 * @returns {Promise<{reminders:Reminder[],coverage:'complete'|'partial'}>}
 */
export async function readDueResult (client) {
  const due = [];
  /** @type {Set<number>} */
  const ids = new Set();
  let total;
  let capped = false;
  do {
    const result = await client.callTool({
      name: 'due_todos',
      arguments: { limit: 50, offset: due.length },
    });
    const envelope = z.object({ isError: z.boolean().optional(), structuredContent: z.unknown() }).parse(result);
    if (envelope.isError) throw new Error('due_todos failed');
    const page = duePage.parse(envelope.structuredContent);
    if (page.entries.length !== page.returned ||
        page.total < due.length + page.returned ||
        page.truncated !== (due.length + page.returned < page.total) ||
        (page.truncated && !page.returned)) {
      throw new Error('Incomplete or invalid due_todos page');
    }
    total ??= page.total;
    capped ||= page.capped ?? false;
    if (total !== page.total) throw new Error('Liggare result count changed during paging');
    for (const row of page.entries) {
      const item = reminder(row);
      if (ids.has(item.id)) throw new Error('Repeated Liggare ID during paging');
      ids.add(item.id);
      due.push(item);
    }
  } while (due.length < total);
  return { reminders: due, coverage: capped ? 'partial' : 'complete' };
}

/**
 * @param {{callTool:(request: DueRequest) => Promise<unknown>}} client
 * @returns {Promise<Reminder[]>}
 */
export async function readDue (client) {
  const result = await readDueResult(client);
  return result.reminders;
}

/**
 * @param {string} root
 * @returns {string}
 */
function ledgerPath (root) {
  return resolve(root, process.env['LIGGARE_LEDGER'] || '.liggare/ledger.sqlite');
}

/**
 * @typedef {{root:string,signal?:AbortSignal|undefined,version?:string|undefined}} ReadContext
 */

/**
 * @param {ReadContext} context
 * @returns {Promise<{reminders:Reminder[],coverage:'complete'|'partial'}>}
 */
async function readLiggare ({ root, signal, version = 'unknown' }) {
  const ledger = ledgerPath(root);
  const info = await stat(ledger);
  if (!info.isFile() || !info.size) throw new Error(`Expected an existing ledger at ${ledger}`);

  const client = new Client({ name: 'diarie-liggare', version });
  const transport = new StdioClientTransport({
    command: 'liggare-mcp',
    cwd: dirname(process.execPath),
    env: { LIGGARE_LEDGER: ledger, LIGGARE_ENABLE_SCAN: '0', LIGGARE_EXPERIMENTAL_WRITES: '0' },
    stderr: 'ignore',
  });
  // `client.close()` waits for the server to end by itself, and Diarie will not wait for that. The
  // server only reads, so stopping it at once loses nothing.
  const stop = () => { if (transport.pid) process.kill(transport.pid, 'SIGKILL'); };
  signal?.throwIfAborted();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await client.connect(transport);
    return await readDueResult(client);
  } finally {
    signal?.removeEventListener('abort', stop);
    await client.close();
  }
}

/**
 * @param {'complete'|'partial'} state
 * @param {string} root
 * @returns {Coverage[]}
 */
function coverageOf (state, root) {
  const scope = ledgerPath(root);
  const claim = 'all due unresolved TODOs reported by the current ledger pagination';
  return [state === 'partial'
    ? { scope, claim, state, reason: 'the Liggare posting was capped before its full scope was available' }
    : { scope, claim, state }];
}

/**
 * @param {ReadContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot (context) {
  const { root } = context;
  const result = await readLiggare(context).catch(cause => {
    // Only a missing LEDGER is a missing source. A missing `liggare-mcp` also raises ENOENT, from spawn.
    const code = isErrorWithCode(cause) && cause.code === 'ENOENT' && 'syscall' in cause && cause.syscall === 'stat'
      ? 'ENOSOURCE'
      : 'EREAD';
    throw Object.assign(
      new Error(`Cannot read Liggare checklist: ${String(cause)}`, { cause }),
      { code }
    );
  });
  return {
    protocol: 1,
    provider: providerId('liggare'),
    scope: ledgerPath(root),
    facts: result.reminders.map(item => ({
      kind: /** @type {const} */ ('observation'),
      role: /** @type {const} */ ('checklist'),
      nativeId: nativeId(String(item.id)),
      payload: {
        title: item.title,
        checked: false,
        headings: ['Due in Liggare'],
        links: [],
        issueRefs: [],
      },
      at: { file: item.source.file, start: item.source.line, end: item.source.line, unit: /** @type {const} */ ('line') },
    })),
    diagnostics: [],
    coverage: coverageOf(result.coverage, root),
    metadata: { fileCount: 1, kind: 'checklist' },
  };
}

/** @satisfies {SourcePlugin & ContributorPlugin} */
const liggare = {
  name: 'liggare',
  displayName: 'Liggare',
  description: 'Due code TODOs from a Liggare ledger.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-liggare#readme',
  how ({ root }) {
    return {
      covers: [`Uses due, unresolved code TODOs from the existing Liggare ledger at ${ledgerPath(root)}.`],
      limitations: [
        { description: 'future or resolved TODOs, which the due view excludes.' },
        { description: 'changes since the last ledger update. Diarie uses the read-only due view.' },
      ],
    };
  },
  readSnapshot,
  lintSnapshot: readSnapshot,
  /**
   * @param {ReadContext} context
   * @returns {Promise<{due: Reminder[], coverage: Coverage[]}>}
   */
  async contribute (context) {
    const result = await readLiggare(context).catch(cause => {
      throw Object.assign(new Error(cause instanceof Error ? cause.message : String(cause), { cause }), { code: 'ELIGGARE' });
    });
    return { due: result.reminders, coverage: coverageOf(result.coverage, context.root) };
  },
};

export default liggare;
