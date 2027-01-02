import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';

import { factNamespace, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { Coverage, ExtensionContext, ExtensionPlugin, Fact, Snapshot } from 'diarie/extensions' */

const run = promisify(execFile);

const WEB = 'https://tangled.org';
const TICKET = 'org.tangled.track.ticket';
const PAGE_SIZE = 100;
/** From each end of the list. */
const MAX_PAGES = 25;
const MAX_RECORDS = 2 * MAX_PAGES * PAGE_SIZE;

/** `owner/name`, or the DID of the project itself. */
const PROJECT = String.raw`did:[a-z]+:[\w.:%-]+|(?:did:[a-z]+:[\w.:%-]+|(?!\.{1,2}\/)[\w.-]+)\/(?!\.{1,2}(?:\.git)?\/? )[\w.-]+?`;
/** A partial clone adds its filter at the end of the line, as in `(fetch) [blob:none]`. */
const REMOTE = new RegExp(
  String.raw`^(\S+)\t(?:https?://(?:[^@/]+@)?|ssh://git@|git@)tangled\.(?:org|sh)[/:](${PROJECT})(?:\.git)?/? \(fetch\)(?: \[[^\]\n]*\])?$`,
  'gm'
);
/**
 * Where Tangled sends Git: the server that has the project, called a knot, and the project's DID.
 *
 * Not an IP address or a name that only a local network has. That is a check of the name only: a public
 * name can still lead to a private address.
 */
const HOME = /^https:\/\/((?:[\w-]+\.)+(?!(?:local|localhost|internal|arpa)\/)[a-z][\w-]*)\/(did:[a-z]+:[\w.:%-]+)\/info\/refs(?:\?|$)/i;

const page = z.object({
  cursor: z.string().min(1).nullish(),
  records: z.array(z.object({
    uri: z.string(),
    value: z.object({
      title: z.object({ text: z.string() }),
      state: z.enum(['open', 'closed', 'completed']),
      targetBranch: z.string().nullish(),
    }),
  })),
});

/** @typedef {z.infer<typeof page>['records'][number]} Ticket */

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {Error & {code:string}}
 */
function noSource (message, cause) {
  return Object.assign(new Error(message, { cause }), { code: 'ENOSOURCE' });
}

/**
 * The Tangled project of a checkout: `upstream`, then `origin`, then the only one there is.
 *
 * @param {string} root
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<string>}
 */
async function projectOf (root, signal) {
  // A Git hook sets GIT_DIR and others, and they would win over the directory it is run in.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const { stdout } = await run('git', ['-C', resolve(root), 'remote', '-v'], { cwd: dirname(process.execPath), env, ...(signal && { signal }) })
    .catch(cause => { throw noSource(`Cannot find the Git remotes of ${root}`, cause); });
  const remotes = new Map([...stdout.matchAll(REMOTE)].map(([, remote = '', project = '']) => [remote, project]));
  const [first, ...others] = new Set(remotes.values());
  const project = remotes.get('upstream') ?? remotes.get('origin') ?? (others.length ? undefined : first);
  if (project !== undefined) return project;
  throw noSource(first === undefined
    ? 'No Git remote is on tangled.org'
    : `Several Git remotes are on tangled.org, and none is named upstream or origin: ${[first, ...others].join(', ')}`);
}

/**
 * Tangled answers a Git client with a redirect to where the project lives. That is one request, and
 * needs neither the owner's identity nor an index of issues.
 *
 * @param {string} project
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{did:string,knot:string}>}
 */
async function homeOf (project, signal) {
  const { headers, status } = await fetch(`${WEB}/${project}/info/refs?service=git-upload-pack`, {
    headers: { 'user-agent': 'diarie-tangled' },
    redirect: 'manual',
    ...(signal && { signal }),
  });
  const [, knot, did] = HOME.exec(headers.get('location') ?? '') ?? [];
  if (knot && did) return { did, knot };
  if (status === 404) throw new Error(`Tangled has no project ${project}, or it is private`);
  throw new Error(`Tangled answered ${status} for ${project}, without naming a public server that has it`);
}

/**
 * Every ticket of a project, read from both ends of the list at once, which takes half the time.
 *
 * @param {{did:string,knot:string,project:string,signal:AbortSignal|undefined}} options
 * @returns {Promise<{complete:boolean,records:Ticket[]}>}
 */
async function ticketsOf ({ did, knot, project, signal }) {
  /**
   * @param {boolean} reverse
   * @param {string} [cursor]
   * @returns {Promise<{next:string|undefined,records:Ticket[]}>}
   */
  const read = async (reverse, cursor) => {
    const query = new URLSearchParams({
      repo: did, collection: TICKET, limit: String(PAGE_SIZE), ...(reverse && { reverse: 'true' }), ...(cursor && { cursor }),
    });
    const response = await fetch(`https://${knot}/xrpc/com.atproto.repo.listRecords?${query}`, {
      headers: { 'user-agent': 'diarie-tangled' },
      // The knot has been named already. Being sent on from there is not expected.
      redirect: 'error',
      ...(signal && { signal }),
    });
    if (!response.ok) throw new Error(`${knot} answered ${response.status} for the issues of ${project}`);
    const { cursor: next, records } = page.parse(await response.json());
    if (next && next === cursor && records.length) throw new Error(`${knot} gave the same page of issues twice for ${project}`);
    // The last page can have a cursor too. The one after it is then empty.
    return { next: records.length && next ? next : undefined, records };
  };

  /** @type {Map<string,Ticket>} */
  const forward = new Map();
  /** @type {Map<string,Ticket>} */
  const backward = new Map();

  /**
   * Seeing the same ticket from both ends is how we know the pages meet. Seeing
   * it twice from the same end, or with different data, means the read shifted.
   *
   * @param {boolean} reverse
   * @param {Ticket[]} records
   * @returns {boolean}
   */
  const collect = (reverse, records) => {
    const own = reverse ? backward : forward;
    const other = reverse ? forward : backward;
    let overlap = false;
    for (const record of records) {
      if (own.has(record.uri)) throw new Error(`${knot} returned ${record.uri} more than once for ${project}. Try again.`);
      const seen = other.get(record.uri);
      if (seen) {
        if (!isDeepStrictEqual(seen, record)) throw new Error(`${record.uri} changed during the read of ${project}. Try again.`);
        overlap = true;
      }
      own.set(record.uri, record);
    }
    return overlap;
  };
  const first = await read(false);
  collect(false, first.records);
  if (!first.next) return { complete: true, records: first.records };

  let complete = false;
  let stopped = false;
  /**
   * @param {boolean} reverse
   * @param {string|undefined} cursor
   * @param {number} pages
   * @returns {Promise<void>}
   */
  const walk = async (reverse, cursor, pages) => {
    while (!stopped && pages-- > 0) {
      const { next, records } = await read(reverse, cursor);
      // A server that does not know `reverse` starts from the same end. That is not the two meeting.
      if (reverse && !cursor && records[0]?.uri === first.records[0]?.uri) return;
      // A reverse walk that ends without reaching the first page proves nothing
      // about what is in between. Let the forward walk continue.
      if (collect(reverse, records) || (!reverse && !next)) complete = stopped = true;
      if (!next) return;
      cursor = next;
    }
  };
  try {
    await Promise.all([walk(false, first.next, MAX_PAGES - 1), walk(true, undefined, MAX_PAGES)]);
  } finally {
    stopped = true;
  }
  // In the order of the list, whichever end was faster.
  return { complete, records: [...new Map([...forward, ...[...backward].toReversed()]).values()] };
}

/**
 * @param {ExtensionContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot ({ root, signal }) {
  const project = await projectOf(root, signal);
  const { did, knot } = await homeOf(project, signal);
  const namespace = factNamespace(project);

  const { complete, records } = await ticketsOf({ did, knot, project, signal });
  /** @type {Fact[]} */
  const facts = [];
  for (const { uri, value: { state, targetBranch, title } } of records) {
    // A pull request is a ticket too, and has a target branch.
    if (state !== 'open' || typeof targetBranch === 'string') continue;
    const key = uri.slice(uri.lastIndexOf('/') + 1);
    facts.push({
      kind: 'declaration',
      entity: 'task',
      // Older issues have a number, and are written as "#12". Newer ones have a random key.
      key: { namespace, id: /^\d+$/.test(key) ? `#${key}` : key },
      payload: { title: title.text, status: 'pending', type: 'task' },
      at: { url: `${WEB}/${project}/issues/${key}` },
    });
  }

  const scope = `${WEB}/${project}/issues`;
  const claim = 'open issues';
  /** @type {Coverage} */
  const coverage = complete
    ? { scope, claim, state: 'complete' }
    : { scope, claim, state: 'partial', reason: `read ${records.length} issues and pull requests before the page limit. There may be more` };
  return {
    protocol: 1,
    provider: providerId('tangled'),
    scope,
    facts,
    diagnostics: [],
    coverage: [coverage],
    metadata: { kind: 'graph' },
  };
}

/** @satisfies {ExtensionPlugin} */
const tangled = {
  name: 'tangled',
  displayName: 'Tangled Issues',
  description: 'Open issues of the Tangled project, from the server that hosts it.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-tangled#readme',
  how () {
    return {
      covers: [
        'Reads the open issues of the Tangled project that the Git remotes name, upstream before origin.',
        'Needs no key. Asks tangled.org where the project is, and that server for its issues.',
      ],
      limitations: [
        { description: 'dependencies between issues, which Tangled does not have.' },
        { description: 'labels, assignees, priority and whether the project intends to work on an issue.' },
        { description: `more than ${MAX_RECORDS} issues and pull requests, open or not.` },
      ],
    };
  },
  readSnapshot,
};

export default tangled;
