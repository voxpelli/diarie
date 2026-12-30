import { tmpdir } from 'node:os';
import {
  mkdtemp, readdir, rm, stat,
} from 'node:fs/promises';
import {
  isAbsolute, join, relative, resolve, sep,
} from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { isErrorWithCode, isKeyWithType } from '@voxpelli/typed-utils';
import { nativeId, parseContribution, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { ContributorContext, ContributorOutput, Coverage, ExtensionPlugin, Snapshot } from 'diarie/extensions' */

/** @typedef {{id:number,title:string,annotation?:string,term:string,condition:string|null,isDue:boolean,source:{file:string,line:number}}} Entry */

const recordedTags = z.object({
  scope: z.string().optional(),
  assignee: z.string().optional(),
  priority: z.string().optional(),
  area: z.string().optional(),
});

const page = z.object({
  total: z.int().nonnegative(),
  returned: z.int().nonnegative(),
  truncated: z.boolean(),
  capped: z.boolean().optional(),
  entries: z.array(z.object({
    todo_id: z.int().positive(),
    file_path: z.string().min(1),
    line: z.int().positive(),
    term: z.string().min(1),
    comment: z.string(),
    condition_raw: z.string().nullable(),
    sub_tags: z.string(),
    is_expired: z.union([z.literal(0), z.literal(1)]),
    is_resolved: z.union([z.literal(0), z.literal(1)]),
  })),
});

/**
 * @param {z.infer<typeof page>['entries'][number]} row
 * @returns {Entry}
 */
function entryOf (row) {
  // Some scanners remove these tokens from the message. A scoped npm
  // package and an issue reference can look like an assignee and an area.
  // Show what was recorded without reparsing the message or guessing roles.
  const { area, assignee, priority, scope } = recordedTags.parse(JSON.parse(row.sub_tags));
  const tags = [assignee && `@${assignee}`, priority && `!${priority}`, area && `#${area}`].filter(Boolean).join(' ');
  const marker = scope ? `${row.term}(${scope})` : row.term;
  const condition = row.condition_raw && `[${row.condition_raw}]`;
  const annotation = [marker, condition, tags && `(ledger tags ${tags})`].filter(Boolean).join(' ');
  return {
    id: row.todo_id,
    term: row.term,
    title: row.comment || row.term,
    ...(scope || condition || tags ? { annotation } : {}),
    condition: row.condition_raw,
    isDue: row.is_expired === 1,
    source: { file: row.file_path, line: row.line },
  };
}

/**
 * Every comment on file that is not resolved. This is the only thing that knows how Liggare is asked.
 *
 * @typedef {{name:'list_todos',arguments:{limit:number,offset:number}}} ListRequest
 * @param {{callTool:(request: ListRequest) => Promise<unknown>}} client
 * @returns {Promise<{entries:Entry[],coverage:'complete'|'partial'}>}
 */
export async function readEntries (client) {
  /** @type {Entry[]} */
  const entries = [];
  /** @type {Set<number>} */
  const ids = new Set();
  let total;
  let capped = false;
  do {
    const result = await client.callTool({
      name: 'list_todos',
      arguments: { limit: 1000, offset: ids.size },
    });
    const envelope = z.object({
      isError: z.boolean().optional(),
      content: z.array(z.unknown()).optional(),
      structuredContent: z.unknown().optional(),
    }).parse(result);
    if (envelope.isError) {
      const first = envelope.content?.[0];
      const detail = isKeyWithType(first, 'text', 'string') ? `: ${first.text}` : '';
      throw new Error(`list_todos failed${detail}`);
    }
    const answer = page.parse(envelope.structuredContent);
    if (answer.entries.length !== answer.returned ||
        answer.total < ids.size + answer.returned ||
        answer.truncated !== (ids.size + answer.returned < answer.total) ||
        (answer.truncated && !answer.returned)) {
      throw new Error('Incomplete or invalid list_todos page');
    }
    total ??= answer.total;
    capped ||= answer.capped ?? false;
    if (total !== answer.total) throw new Error('Liggare result count changed during paging');
    for (const row of answer.entries) {
      if (ids.has(row.todo_id)) throw new Error('Repeated Liggare ID during paging');
      ids.add(row.todo_id);
      if (!row.is_resolved) entries.push(entryOf(row));
    }
  } while (ids.size < total);
  return { entries, coverage: capped ? 'partial' : 'complete' };
}

/**
 * A FIXME says that something is wrong now, and a TODO that is due has waited long enough. Both are
 * work. The rest are only there to be reminded of.
 *
 * @param {Entry} entry
 * @returns {boolean}
 */
function isWork ({ isDue, term }) {
  return isDue || term.toUpperCase() === 'FIXME';
}

/**
 * @param {Entry[]} entries
 * @returns {Omit<Entry, 'isDue'>[]}
 */
function remindersOf (entries) {
  return entries.filter(entry => !isWork(entry)).map(({ isDue: _, ...reminder }) => reminder);
}

/**
 * @param {string} root
 * @returns {string}
 */
function ledgerPath (root) {
  return resolve(root, process.env['LIGGARE_LEDGER'] || '.liggare/ledger.sqlite');
}

/**
 * The ledger has absolute paths, and Diarie shows them from the project's root.
 *
 * @param {string} root
 * @param {string} file
 * @returns {string}
 */
function inProject (root, file) {
  const path = relative(root, resolve(root, file));
  return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path) ? file : path;
}

/**
 * @typedef {{root:string,signal?:AbortSignal|undefined,version?:string|undefined}} ReadContext
 */

/**
 * @param {ReadContext} context
 * @param {string} ledger
 * @returns {ReturnType<typeof readEntries>}
 */
async function readLiggare (context, ledger) {
  const { signal } = context;
  const info = await stat(ledger).catch(cause => {
    if (!isErrorWithCode(cause) || cause.code !== 'ENOENT') throw cause;
    throw Object.assign(new Error(`There is no Liggare ledger at ${ledger}. Run \`liggare scan\` to make one`, { cause }), { code: 'ENOSOURCE' });
  });
  if (!info.isFile() || !info.size) throw new Error(`Expected an existing ledger at ${ledger}`);

  // Liggare applies its schema on open, even for list_todos. Pass a
  // read-only SQLite URI. Encode separators too so its directory setup
  // sees "." and never tries to create a directory named "file:".
  const uri = `file:${encodeURIComponent(ledger)}?mode=ro`;
  signal?.throwIfAborted();
  const cwd = await mkdtemp(join(tmpdir(), 'diarie-liggare-'));
  try {
    const result = await listLedger(context, cwd, uri);
    // A server treating the URI as a filename could create an empty
    // register and return success. Never accept that as the real list.
    const created = await readdir(cwd);
    if (created.length) throw new Error('liggare-mcp did not open the ledger read-only');
    return result;
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

/**
 * @param {ReadContext} context
 * @param {string} cwd A private, empty working directory.
 * @param {string} uri
 * @returns {ReturnType<typeof readEntries>}
 */
async function listLedger ({ root, signal, version = 'unknown' }, cwd, uri) {
  const client = new Client({ name: 'diarie-liggare', version });
  const transport = new StdioClientTransport({
    command: 'liggare-mcp',
    cwd,
    env: { LIGGARE_LEDGER: uri, LIGGARE_ENABLE_SCAN: '0', LIGGARE_EXPERIMENTAL_WRITES: '0' },
    stderr: 'ignore',
  });
  // `client.close()` waits for the server to end by itself, and Diarie will not wait for that. The
  // server only reads, so stopping it at once loses nothing.
  const stop = () => {
    // It can have ended already. An error thrown in here would end Diarie.
    try { if (transport.pid) process.kill(transport.pid, 'SIGKILL'); } catch {}
  };
  signal?.throwIfAborted();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await client.connect(transport);
    const { coverage, entries } = await readEntries(client);
    return { coverage, entries: entries.map(entry => ({ ...entry, source: { ...entry.source, file: inProject(root, entry.source.file) } })) };
  } finally {
    signal?.removeEventListener('abort', stop);
    await client.close();
  }
}

/**
 * @param {'complete'|'partial'} state
 * @param {string} scope
 * @returns {Coverage[]}
 */
function coverageOf (state, scope) {
  const claim = 'unresolved comments saved in the Liggare ledger (check the scan report for file coverage)';
  return [state === 'partial'
    ? { scope, claim, state, reason: 'the Liggare posting was capped before its full scope was available' }
    : { scope, claim, state }];
}

/**
 * @param {ReadContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot (context) {
  const ledger = ledgerPath(context.root);
  const result = await readLiggare(context, ledger).catch(cause => {
    if (isErrorWithCode(cause) && cause.code === 'ENOSOURCE') throw cause;
    throw Object.assign(
      new Error(`Cannot read the Liggare ledger at ${ledger}`, { cause }),
      { code: 'EREAD' }
    );
  });
  return {
    protocol: 1,
    provider: providerId('liggare'),
    scope: ledger,
    facts: result.entries.filter(item => isWork(item)).map(item => ({
      kind: /** @type {const} */ ('observation'),
      role: /** @type {const} */ ('checklist'),
      nativeId: nativeId(String(item.id)),
      payload: {
        title: item.title,
        ...(item.annotation && { annotation: item.annotation }),
        checked: false,
        headings: ['Liggare', item.isDue ? 'Due' : item.term],
        links: [],
        issueRefs: [],
      },
      at: { file: item.source.file, start: item.source.line, end: item.source.line, unit: /** @type {const} */ ('line') },
    })),
    diagnostics: [],
    coverage: coverageOf(result.coverage, ledger),
    metadata: { fileCount: 1, kind: 'checklist', reminders: remindersOf(result.entries) },
  };
}

/** @satisfies {ExtensionPlugin} */
const liggare = {
  name: 'liggare',
  displayName: 'Liggare',
  description: 'FIXMEs and due TODOs or XXX comments as open candidates. Other comments are reminders.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-liggare#readme',
  how ({ root }) {
    return {
      covers: [
        `Reads the unresolved comments in the existing Liggare ledger at ${ledgerPath(root)}.`,
        'Every FIXME is a candidate, even with a future condition. TODO and XXX are candidates when the ledger marks them due.',
        'Open the source line to check the condition and surrounding code.',
      ],
      limitations: [
        { description: 'files outside the scan. A complete ledger listing can miss a due TODO in a file the scan never reached. Check the scan report.' },
        { description: 'changes since the last `liggare scan`. Diarie only reads the ledger.' },
        { description: 'repeated comments. Identical messages in one file can share a ledger entry even with different conditions.' },
        { description: 'assignment. A ledger tag like @name may come from a package name or a mention. Check the original comment.' },
      ],
    };
  },
  readSnapshot,
  lintSnapshot: readSnapshot,
  /**
   * @param {ContributorContext} context
   * @returns {Promise<ContributorOutput>}
   */
  async contribute (context) {
    try {
      // Only a standalone call needs to open the ledger. A project read has it already.
      const { snapshot } = context;
      if (snapshot) {
        const reminders = snapshot.metadata?.['reminders'];
        if (!Array.isArray(reminders)) throw new Error('Liggare snapshot is missing its reminders');
        return parseContribution({ reminders, coverage: snapshot.coverage });
      }
      const ledger = ledgerPath(context.root);
      const result = await readLiggare(context, ledger);
      return { reminders: remindersOf(result.entries), coverage: coverageOf(result.coverage, ledger) };
    } catch (cause) {
      throw Object.assign(new Error(cause instanceof Error ? cause.message : String(cause), { cause }), { code: 'ELIGGARE' });
    }
  },
};

export default liggare;
