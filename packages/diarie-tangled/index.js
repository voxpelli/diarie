import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';

import { factNamespace, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { Coverage, ExtensionContext, ExtensionPlugin, Fact, Snapshot } from 'diarie/extensions' */

const run = promisify(execFile);

const WEB = 'https://tangled.org';
const TICKET = 'org.tangled.track.ticket';
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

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
 * @param {ExtensionContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot ({ root, signal }) {
  const project = await projectOf(root, signal);
  const { did, knot } = await homeOf(project, signal);
  const namespace = factNamespace(project);

  /** @type {Fact[]} */
  const facts = [];
  /** @type {string|undefined} */
  let cursor;
  let pages = 0;
  do {
    const query = new URLSearchParams({ repo: did, collection: TICKET, limit: String(PAGE_SIZE), ...(cursor && { cursor }) });
    const response = await fetch(`https://${knot}/xrpc/com.atproto.repo.listRecords?${query}`, {
      headers: { 'user-agent': 'diarie-tangled' },
      // The knot has been named already. Being sent on from there is not expected.
      redirect: 'error',
      ...(signal && { signal }),
    });
    if (!response.ok) throw new Error(`${knot} answered ${response.status} for the issues of ${project}`);
    const { cursor: next, records } = page.parse(await response.json());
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
    // The last page can have a cursor too. The one after it is then empty.
    cursor = records.length && next && next !== cursor ? next : undefined;
  } while (cursor !== undefined && ++pages < MAX_PAGES);

  const scope = `${WEB}/${project}/issues`;
  const claim = 'open issues';
  /** @type {Coverage} */
  const coverage = cursor === undefined
    ? { scope, claim, state: 'complete' }
    : { scope, claim, state: 'partial', reason: `only the first ${MAX_PAGES * PAGE_SIZE} issues and pull requests were read` };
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
        { description: 'labels, assignees and priority.' },
        { description: `more than ${MAX_PAGES * PAGE_SIZE} issues and pull requests, open or not.` },
      ],
    };
  },
  readSnapshot,
};

export default tangled;
