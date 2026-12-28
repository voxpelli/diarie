import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';
import { z } from 'zod';

import { InputError } from '../../utils/errors.js';

/** @typedef {import('../../extensions.js').Reminder} Reminder */

const duePage = z.object({
  total: z.int().nonnegative(),
  returned: z.int().nonnegative(),
  truncated: z.boolean(),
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
 * @returns {Promise<Reminder[]>}
 */
export async function readDue (client) {
  const due = [];
  /** @type {Set<number>} */
  const ids = new Set();
  let total;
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

/**
 * @param {string} root
 * @param {string} version
 * @returns {Promise<Reminder[]>}
 */
async function readLiggare (root, version) {
  const cwd = resolve(root);
  const ledger = ledgerPath(cwd);
  const info = await stat(ledger);
  if (!info.isFile() || !info.size) throw new Error(`Expected an existing ledger at ${ledger}`);

  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/stdio.js'),
  ]);
  const client = new Client({ name: 'diarie', version });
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

/**
 * @param {string} root
 * @returns {string}
 */
function ledgerPath (root) {
  return resolve(root, process.env['LIGGARE_LEDGER'] || '.liggare/ledger.sqlite');
}

/** @type {import('../../extensions.js').Extension & import('../../extensions.js').SourceExtension} */
const liggare = {
  name: 'liggare',
  how ({ root }) {
    return {
      covers: [`Uses due, unresolved code TODOs from the existing Liggare ledger at ${ledgerPath(root)}.`],
      limitations: [
        { description: 'future or resolved TODOs, which the due view excludes.' },
        { description: 'changes since the last ledger update. Diarie uses the read-only due view.' },
      ],
    };
  },
  async readSource ({ root, version = 'unknown' }) {
    const reminders = await readLiggare(root, version).catch(cause => {
      const code = isErrorWithCode(cause) && cause.code === 'ENOENT'
        ? 'ENOSOURCE'
        : 'EREAD';
      throw new InputError(`Cannot read Liggare checklist: ${String(cause)}`, undefined, code, { cause });
    });
    const items = reminders.map(reminder => ({
      title: reminder.title,
      checked: false,
      headings: ['Due in Liggare'],
      source: reminder.source,
      links: [],
      issueRefs: [],
      reminder,
    }));
    return { kind: 'checklist', items, warnings: [], validation: { errors: [], warnings: [], notices: [], fileCount: 1 } };
  },
  async lintTasks ({ root, ...context }) {
    // Explicitly selecting Liggare as a source validates the current ledger
    // response. Selecting the reminder contribution does not start MCP to lint.
    if ('source' in context) {
      await liggare.readSource({ root, source: 'liggare' });
      return { errors: [], warnings: [], notices: [], fileCount: 1 };
    }
    return { errors: [], warnings: [], notices: [], fileCount: 0 };
  },
  async contribute ({ root, version = 'unknown' }) {
    return { due: await readLiggare(root, version) };
  },
};

export default liggare;
