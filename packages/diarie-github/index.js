import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { factNamespace, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { Coverage, Fact, Snapshot, SourceContext, SourcePlugin } from 'diarie/extensions' */

const run = promisify(execFile);

const API = 'https://api.github.com';
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
/** Requests at a time for the issues that need one of their own. */
const BATCH = 8;

const REMOTE = /^(\S+)\t(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git:\/\/|git@)github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/? \(fetch\)$/gm;

const issue = z.object({
  number: z.int().positive(),
  title: z.string(),
  state: z.enum(['open', 'closed']),
  state_reason: z.string().nullish(),
  updated_at: z.iso.datetime(),
  html_url: z.url(),
  repository_url: z.string().regex(/\/repos\/[^/]+\/[^/]+$/),
  labels: z.array(z.union([z.string(), z.object({ name: z.string().nullish() })])),
  pull_request: z.unknown().optional(),
  issue_dependencies_summary: z.object({ blocked_by: z.int().nonnegative() }).nullish(),
  sub_issues_summary: z.object({ total: z.int().nonnegative(), completed: z.int().nonnegative() }).nullish(),
});

const issues = z.array(issue);

const events = z.array(z.object({ event: z.string(), created_at: z.iso.datetime() }));

/** @typedef {z.infer<typeof issue>} Issue */

/**
 * @param {string} message
 * @param {unknown} [cause]
 * @returns {Error & {code:string}}
 */
function noSource (message, cause) {
  return Object.assign(new Error(message, { cause }), { code: 'ENOSOURCE' });
}

/**
 * The GitHub repository of a checkout. A fork's issues are in the one it came from, so `upstream`
 * wins over `origin`, as it does in GitHub's own CLI.
 *
 * @param {string} root
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<string>}
 */
async function repositoryOf (root, signal) {
  // A Git hook sets GIT_DIR and others, and they would win over the directory it is run in.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const { stdout } = await run('git', ['remote', '-v'], { cwd: root, env, ...(signal && { signal }) })
    .catch(cause => { throw noSource(`Cannot find the Git remotes of ${root}`, cause); });
  const remotes = new Map([...stdout.matchAll(REMOTE)].map(([, remote, owner, name]) => [remote, `${owner}/${name}`]));
  const [first, ...others] = new Set(remotes.values());
  const repository = remotes.get('upstream') ?? remotes.get('origin') ?? (others.length ? undefined : first);
  if (repository !== undefined) return repository;
  throw noSource(first === undefined
    ? 'No Git remote is on github.com'
    : `Several Git remotes are on github.com, and none is named upstream or origin: ${[first, ...others].join(', ')}`);
}

/**
 * @param {Response} response
 * @param {string} path
 * @param {boolean} authorized
 * @returns {string}
 */
function refusal ({ headers, status }, path, authorized) {
  const hint = authorized ? '' : ' Set GITHUB_TOKEN to read with your own access.';
  if ((status === 403 || status === 429) && headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset'));
    return `GitHub's rate limit is used up${reset ? ` until ${new Date(reset * 1000).toISOString()}` : ''}.${hint}`;
  }
  if (status === 401 && authorized) return 'GitHub refused the key in GITHUB_TOKEN or GH_TOKEN. Public repositories need none.';
  if (status === 404) return `GitHub has no ${path}, or it is private.${hint}`;
  return `GitHub answered ${status} for ${path}.${hint}`;
}

/**
 * @template T
 * @param {string} path
 * @param {z.ZodType<T[]>} schema
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{found:T[],more:boolean}>}
 */
async function list (path, schema, signal) {
  const token = process.env['GITHUB_TOKEN'] || process.env['GH_TOKEN'];
  /** @type {T[]} */
  const found = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const response = await fetch(`${API}/${path}${separator}per_page=${PAGE_SIZE}&page=${page}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'diarie-github',
        'x-github-api-version': '2022-11-28',
        // Only ever to GitHub: `fetch` drops it if a redirect leaves this host.
        ...(token && { authorization: `Bearer ${token}` }),
      },
      ...(signal && { signal }),
    });
    if (!response.ok) throw new Error(refusal(response, path, Boolean(token)));
    found.push(...schema.parse(await response.json()));
    if (!/rel="next"/.test(response.headers.get('link') ?? '')) return { found, more: false };
  }
  return { found, more: true };
}

/**
 * @param {Issue} entry
 * @returns {{namespace:ReturnType<typeof factNamespace>,id:string}}
 */
function keyOf ({ number, repository_url: repository }) {
  return { namespace: factNamespace(repository.split('/').slice(-2).join('/')), id: `#${number}` };
}

/**
 * GitHub says in the list that an issue was opened again, but not when. If there are more events than
 * are read, the day is too early, which shows a claim too many and never hides one.
 *
 * @param {Issue} entry
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<string|undefined>}
 */
async function reopenedOn (entry, signal) {
  const { found } = await list(`repos/${keyOf(entry).namespace}/issues/${entry.number}/events`, events, signal);
  return found.filter(({ event }) => event === 'reopened').map(({ created_at: at }) => at.slice(0, 10)).toSorted().at(-1);
}

/**
 * @param {Issue} entry
 * @param {string|undefined} reopened
 * @returns {Fact}
 */
function declaration (entry, reopened) {
  const labels = entry.labels.flatMap(label => (typeof label === 'string' ? label : label.name) || []);
  return {
    kind: 'declaration',
    entity: 'task',
    key: keyOf(entry),
    payload: {
      title: entry.title,
      status: entry.state === 'open' ? 'pending' : 'completed',
      type: 'task',
      ...(labels.length && { labels }),
      updated: entry.updated_at.slice(0, 10),
      ...(reopened !== undefined && { reopened }),
    },
    at: { url: entry.html_url },
  };
}

/**
 * What an issue waits for: the open issues that block it, and its open sub-issues.
 *
 * @param {Issue} entry
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{blockers:Issue[],children:Issue[],unseen:boolean}>}
 */
async function waitsFor (entry, signal) {
  const { namespace } = keyOf(entry);
  const { issue_dependencies_summary: dependencies, sub_issues_summary: parts } = entry;
  const path = `repos/${namespace}/issues/${entry.number}`;
  const [blockers, children] = await Promise.all([
    dependencies?.blocked_by ? list(`${path}/dependencies/blocked_by`, issues, signal) : undefined,
    parts && parts.total > parts.completed ? list(`${path}/sub_issues`, issues, signal) : undefined,
  ]);
  const open = (blockers?.found ?? []).filter(({ state }) => state === 'open');
  return {
    blockers: open,
    children: (children?.found ?? []).filter(({ state }) => state === 'open'),
    // The count can be higher than the list, for example if a blocker is in a repository you cannot see.
    unseen: open.length < (dependencies?.blocked_by ?? 0),
  };
}

/**
 * @param {SourceContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot ({ root, signal }) {
  const repository = await repositoryOf(root, signal);
  const { found, more } = await list(`repos/${repository}/issues?state=open`, issues, signal);
  // GitHub lists pull requests as issues.
  const open = found.filter(entry => !entry.pull_request);

  /** @type {Map<string, Issue>} */
  const declared = new Map(open.map(entry => [entry.html_url, entry]));
  /** @type {Fact[]} */
  const relations = [];
  const waiting = open.filter(({ issue_dependencies_summary: dependencies, sub_issues_summary: parts }) =>
    dependencies?.blocked_by || (parts && parts.total > parts.completed));
  for (let start = 0; start < waiting.length; start += BATCH) {
    const batch = waiting.slice(start, start + BATCH);
    const answers = await Promise.all(batch.map(async entry => ({ entry, ...await waitsFor(entry, signal) })));
    for (const { blockers, children, entry, unseen } of answers) {
      const at = { url: entry.html_url };
      const key = keyOf(entry);
      for (const other of [...blockers, ...children]) {
        // From another repository, or past the last page. It has to be stated to be waited for.
        if (!declared.has(other.html_url)) declared.set(other.html_url, other);
      }
      for (const blocker of blockers) relations.push({ kind: 'relation', relation: 'depends-on', from: key, to: keyOf(blocker), at });
      for (const child of children) relations.push({ kind: 'relation', relation: 'contains', from: key, to: keyOf(child), at });
      if (unseen) {
        // It is blocked, by something without a name. An unresolved dependency says just that.
        relations.push({
          kind: 'relation',
          relation: 'depends-on',
          from: key,
          to: { namespace: key.namespace, id: `${key.id}-unseen-blocker` },
          at,
        });
      }
    }
  }

  /** @type {Map<Issue, string|undefined>} */
  const reopened = new Map();
  const again = [...declared.values()].filter(({ state, state_reason: reason }) => state === 'open' && reason === 'reopened');
  for (let start = 0; start < again.length; start += BATCH) {
    await Promise.all(again.slice(start, start + BATCH).map(async entry => { reopened.set(entry, await reopenedOn(entry, signal)); }));
  }

  const scope = `https://github.com/${repository}/issues`;
  const claim = 'open issues';
  /** @type {Coverage} */
  const coverage = more
    ? { scope, claim, state: 'partial', reason: `only the first ${MAX_PAGES * PAGE_SIZE} issues and pull requests were read` }
    : { scope, claim, state: 'complete' };
  return {
    protocol: 1,
    provider: providerId('github'),
    scope,
    facts: [...[...declared.values()].map(entry => declaration(entry, reopened.get(entry))), ...relations],
    diagnostics: [],
    coverage: [coverage],
    metadata: { kind: 'graph' },
  };
}

/** @satisfies {SourcePlugin} */
const github = {
  name: 'github',
  displayName: 'GitHub Issues',
  description: 'Open issues of the GitHub repository, with what blocks them.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-github#readme',
  how () {
    return {
      covers: [
        'Reads the open issues of the GitHub repository that the Git remotes name, upstream before origin.',
        'Uses "blocked by" and sub-issues to determine readiness.',
        'Works without a key for public repositories. Sends GITHUB_TOKEN or GH_TOKEN if one is set.',
      ],
      limitations: [
        { description: 'priority and who is working on an issue. Labels are kept, but not interpreted.' },
        { description: 'dependencies that are only written in the text of an issue.' },
        { description: `more than ${MAX_PAGES * PAGE_SIZE} open issues and pull requests.` },
      ],
    };
  },
  readSnapshot,
};

export default github;
