import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';

import { factNamespace, providerId } from 'diarie/extensions';
import { z } from 'zod';

/** @import { Coverage, ExtensionContext, ExtensionPlugin, Fact, Snapshot } from 'diarie/extensions' */

const run = promisify(execFile);

const API = 'https://api.github.com';
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
/** Requests at a time for the issues that need one of their own. */
const BATCH = 8;
/** Issues found on the way, such as a blocker elsewhere, that are asked about too. Each takes up to two requests. */
const MAX_FOLLOWED = 10;

/** A partial clone adds its filter at the end of the line, as in `(fetch) [blob:none]`. */
const REMOTE = /^(\S+)\t(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git:\/\/|git@)github\.com[/:]([\w-]+)\/(?!\.{1,2}(?:\.git)?\/? )([\w.-]+?)(?:\.git)?\/? \(fetch\)(?: \[[^\]\n]*\])?$/gm;

const issue = z.object({
  number: z.int().positive(),
  title: z.string(),
  state: z.enum(['open', 'closed']),
  state_reason: z.string().nullish(),
  updated_at: z.iso.datetime(),
  html_url: z.url(),
  repository_url: z.string().regex(/^https:\/\/api\.github\.com\/repos\/[\w-]+\/(?!\.{1,2}$)[\w.-]+$/),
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

/** What GitHub will not say about one issue. It says nothing about the others. */
class Refusal extends Error {
  /**
   * @param {string} message
   * @param {number} status
   */
  constructor (message, status) {
    super(message);
    this.status = status;
  }
}

/** Not a server error, a refused key or a rate limit: those hold for the next request too. */
const REFUSED = new Set([403, 404, 410, 451]);

/**
 * GitHub may slow a client down with a 403 that only the text tells from a refusal.
 *
 * @param {Response} response
 * @returns {Promise<boolean>}
 */
async function isLimited (response) {
  const { headers, status } = response;
  if (status === 429) return true;
  if (status !== 403) return false;
  return headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after') || /rate limit/i.test(await response.text());
}

/**
 * @template T
 * @param {Promise<T>} answer
 * @returns {Promise<T|Refusal>}
 */
function orRefusal (answer) {
  return answer.catch(err => {
    if (err instanceof Refusal) return err;
    throw err;
  });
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
  const { stdout } = await run('git', ['-C', resolve(root), 'remote', '-v'], { cwd: dirname(process.execPath), env, ...(signal && { signal }) })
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
 * @param {boolean} limited
 * @returns {string}
 */
function refusal ({ headers, status }, path, authorized, limited) {
  const hint = authorized ? '' : ' Set GITHUB_TOKEN to read with your own access.';
  if ((status === 403 || status === 429) && headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset'));
    return `GitHub's rate limit is used up${reset ? ` until ${new Date(reset * 1000).toISOString()}` : ''}.${hint}`;
  }
  if (limited) return `GitHub asks to slow down. Try again in ${Number(headers.get('retry-after')) || 60} seconds.${hint}`;
  if (status === 401 && authorized) return 'GitHub refused the key in GITHUB_TOKEN or GH_TOKEN. Public repositories need none.';
  if (status === 404) return `GitHub has no ${path}, or it is private.${hint}`;
  return `GitHub answered ${status} for ${path}.${hint}`;
}

/**
 * @returns {string|undefined}
 */
function tokenOf () {
  return process.env['GITHUB_TOKEN'] || process.env['GH_TOKEN'];
}

/**
 * @template T
 * @param {string} path
 * @param {z.ZodType<T[]>} schema
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{found:T[],more:boolean}>}
 */
async function list (path, schema, signal) {
  const token = tokenOf();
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
    if (!response.ok) {
      const limited = await isLimited(response);
      const message = refusal(response, path, Boolean(token), limited);
      throw REFUSED.has(response.status) && !limited ? new Refusal(message, response.status) : new Error(message);
    }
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
 * @param {Issue} entry
 * @returns {string}
 */
function displayOf (entry) {
  const { id, namespace } = keyOf(entry);
  return `${namespace}${id}`;
}

/**
 * The same issue can appear in several lists, but a repeat inside one list can
 * hide a missing row when the repository changes between page requests.
 *
 * @param {string} path
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{found:Issue[],more:boolean}>}
 */
async function listIssues (path, signal) {
  const result = await list(path, issues, signal);
  /** @type {Set<string>} */
  const seen = new Set();
  for (const entry of result.found) {
    const id = displayOf(entry);
    if (seen.has(id)) throw new Error(`GitHub returned ${id} more than once in ${path}. The list may have changed. Try again.`);
    seen.add(id);
  }
  return result;
}

/**
 * @param {string[]} names
 * @returns {string}
 */
function some (names) {
  return names.slice(0, 3).join(', ') + (names.length > 3 ? `, and ${names.length - 3} more` : '');
}

/**
 * GitHub says in the list that an issue was opened again, but not when. If there are more events than
 * are read, the day is too early, which shows a claim too many and never hides one.
 *
 * @param {Issue} entry
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{day:string|undefined,more:boolean}>}
 */
async function reopenedOn (entry, signal) {
  const { found, more } = await list(`repos/${keyOf(entry).namespace}/issues/${entry.number}/events`, events, signal);
  const day = found.filter(({ event }) => event === 'reopened').map(({ created_at: at }) => at.slice(0, 10)).toSorted().at(-1);
  return { day, more };
}

/**
 * @param {Issue} entry
 * @param {string} localRepository
 * @param {string|undefined} reopened
 * @returns {Fact}
 */
function declaration (entry, localRepository, reopened) {
  const key = keyOf(entry);
  const labels = entry.labels.flatMap(label => (typeof label === 'string' ? label : label.name) || []);
  return {
    kind: 'declaration',
    entity: 'task',
    key,
    ...(key.namespace.toLowerCase() === localRepository ? {} : { qualifiedOnly: true }),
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
 * What GitHub counts for an issue. It may leave a count out, and that is not zero.
 *
 * @param {Issue} entry
 * @returns {{blockedBy:number|undefined,openParts:number|undefined}}
 */
function counts ({ issue_dependencies_summary: dependencies, sub_issues_summary: parts }) {
  return { blockedBy: dependencies?.blocked_by, openParts: parts ? parts.total - parts.completed : undefined };
}

/**
 * What an issue waits for: the open issues that block it, and its open sub-issues.
 *
 * @param {Issue} entry
 * @param {boolean} followed Whether to ask also where GitHub gave no count. In the list of the
 *   repository that would take a request for every issue.
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<{blockers:Issue[],children:Issue[],refused:number|undefined,unseenBlocker:boolean,unseenChild:boolean}>}
 */
async function waitsFor (entry, followed, signal) {
  const { namespace } = keyOf(entry);
  const { blockedBy = followed ? 1 : 0, openParts = followed ? 1 : 0 } = counts(entry);
  const path = `repos/${namespace}/issues/${entry.number}`;
  const answers = await Promise.all([
    blockedBy > 0 ? orRefusal(listIssues(`${path}/dependencies/blocked_by`, signal)) : undefined,
    openParts > 0 ? orRefusal(listIssues(`${path}/sub_issues`, signal)) : undefined,
  ]);
  const [blockers, children] = answers.map(answer => answer instanceof Refusal ? undefined : answer);
  const open = (blockers?.found ?? []).filter(({ state }) => state === 'open');
  const openChildren = (children?.found ?? []).filter(({ state }) => state === 'open');
  // A count can be higher than the list, for example if a blocker is in a repository you cannot see.
  return {
    blockers: open,
    children: openChildren,
    refused: answers.find(answer => answer instanceof Refusal)?.status,
    unseenBlocker: answers[0] instanceof Refusal || blockers?.more === true || open.length < (entry.issue_dependencies_summary?.blocked_by ?? 0),
    // GitHub does not say if "completed" includes what was closed as not planned. So the count alone
    // proves nothing, unless a sub-issue is missing from the list as well.
    unseenChild: answers[1] instanceof Refusal || children?.more === true || ((children?.found.length ?? 0) < (entry.sub_issues_summary?.total ?? 0) &&
      openChildren.length < (counts(entry).openParts ?? 0)),
  };
}

/**
 * @param {ExtensionContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot ({ root, signal }) {
  const repository = await repositoryOf(root, signal);
  const { found, more } = await listIssues(`repos/${repository}/issues?state=open`, signal);
  // GitHub lists pull requests as issues.
  const open = found.filter(entry => !entry.pull_request);
  // A rename can leave the Git remote pointing at the old name. The list
  // gives us GitHub's current spelling before we follow any outside links.
  const localRepository = (open[0] ? keyOf(open[0]).namespace : repository).toLowerCase();

  /** @type {Map<string, Issue>} */
  const declared = new Map(open.map(entry => [entry.html_url, entry]));
  /** @type {Fact[]} */
  const relations = [];
  /**
   * It waits for something without a name. A relation to what is not declared says just that.
   *
   * @param {Issue} entry
   * @param {'depends-on'|'contains'} relation
   * @param {string} what
   * @returns {void}
   */
  const waitsForUnnamed = (entry, relation, what) => {
    const key = keyOf(entry);
    relations.push({ kind: 'relation', relation, from: key, to: { ...key, id: `${key.id}-${what}` }, at: { url: entry.html_url } });
  };
  // To ask about each would take a request for every issue, so the answer says that it does not know.
  const uncounted = open.filter(entry => Object.values(counts(entry)).includes(undefined)).length;
  let followed = 0;
  let unfollowed = 0;
  /** @type {string[]} */
  const unanswered = [];
  /** @type {string[]} */
  const unseen = [];
  /** @type {string[]} */
  const undated = [];
  /** @type {string[]} */
  const uncertain = [];
  const waiting = open
    .filter(entry => Object.values(counts(entry)).some(count => count !== undefined && count > 0))
    .map(entry => ({ entry, found: false }));
  while (waiting.length) {
    const batch = waiting.splice(0, BATCH);
    const answers = await Promise.all(batch.map(async ({ entry, found: also }) => ({ entry, ...await waitsFor(entry, also, signal) })));
    for (const { blockers, children, entry, refused, unseenBlocker, unseenChild } of answers) {
      if (refused) unanswered.push(`${displayOf(entry)} (${refused})`);
      else if (unseenBlocker || unseenChild) unseen.push(displayOf(entry));
      const at = { url: entry.html_url };
      const key = keyOf(entry);
      for (const other of [...blockers, ...children]) {
        if (declared.has(other.html_url)) continue;
        // From another repository, or past the last page. It has to be stated to be waited for, and
        // it can be blocked itself.
        declared.set(other.html_url, other);
        if (Object.values(counts(other)).every(count => count !== undefined && count <= 0)) continue;
        if (followed < MAX_FOLLOWED) {
          followed++;
          waiting.push({ entry: other, found: true });
        } else {
          unfollowed++;
          waitsForUnnamed(other, 'depends-on', 'blockers-not-read');
        }
      }
      for (const blocker of blockers) relations.push({ kind: 'relation', relation: 'depends-on', from: key, to: keyOf(blocker), at });
      for (const child of children) relations.push({ kind: 'relation', relation: 'contains', from: key, to: keyOf(child), at });
      if (unseenBlocker) waitsForUnnamed(entry, 'depends-on', 'unseen-blocker');
      if (unseenChild) waitsForUnnamed(entry, 'contains', 'unseen-sub-issue');
    }
  }

  /** @type {Map<Issue, string|undefined>} */
  const reopened = new Map();
  const again = [...declared.values()].filter(({ state, state_reason: reason }) => state === 'open' && reason === 'reopened');
  for (let start = 0; start < again.length; start += BATCH) {
    const batch = again.slice(start, start + BATCH);
    const answers = await Promise.all(batch.map(async entry => ({ entry, result: await orRefusal(reopenedOn(entry, signal)) })));
    for (const { entry, result } of answers) {
      if (result instanceof Refusal) {
        undated.push(`${displayOf(entry)} (${result.status})`);
      } else {
        if (result.more || !result.day) uncertain.push(displayOf(entry));
        reopened.set(entry, result.day);
      }
    }
  }

  const scope = `https://github.com/${repository}/issues`;
  const claim = 'open issues';
  const reasons = [
    ...(more ? [`only the first ${MAX_PAGES * PAGE_SIZE} issues and pull requests were read`] : []),
    ...(unfollowed ? [`what blocks ${unfollowed} of the issues found as blockers or sub-issues was not read`] : []),
    ...(uncounted ? [`GitHub did not say what blocks ${uncounted} of the issues`] : []),
    ...(unanswered.length ? [`GitHub refused to say what holds back ${some(unanswered)}`] : []),
    ...(unseen.length ? [`not all blockers or sub-issues were visible for ${some(unseen)}`] : []),
    ...(uncertain.length ? [`the latest reopening date could not be confirmed for ${some(uncertain)}`] : []),
    ...(undated.length ? [`GitHub refused to say when these were opened again: ${some(undated)}`] : []),
  ];
  const hint = (unanswered.length || undated.length) && !tokenOf() ? '. Set GITHUB_TOKEN to read with your own access' : '';
  /** @type {Coverage} */
  const coverage = reasons.length
    ? { scope, claim, state: 'partial', reason: reasons.join(', and ') + hint }
    : { scope, claim, state: 'complete' };
  return {
    protocol: 1,
    provider: providerId('github'),
    scope,
    facts: [...[...declared.values()].map(entry => declaration(entry, localRepository, reopened.get(entry))), ...relations],
    diagnostics: [],
    coverage: [coverage],
    metadata: { kind: 'graph' },
  };
}

/** @satisfies {ExtensionPlugin} */
const github = {
  name: 'github',
  displayName: 'GitHub Issues',
  description: 'Open issues of the GitHub repository, with what blocks them.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-github#readme',
  how () {
    return {
      covers: [
        'Reads the open issues of the GitHub repository that the Git remotes name, upstream before origin.',
        'Uses "blocked by" and sub-issues to determine readiness. Diarie treats the exact label "epic" as a container.',
        'Works without a key for public repositories. Sends GITHUB_TOKEN or GH_TOKEN if one is set.',
      ],
      limitations: [
        { description: 'priority, assignment and approval. Even an automated dashboard can appear ready if it has no known blockers.' },
        { description: 'dependencies that are only written in the text of an issue.' },
        { description: `more than ${MAX_PAGES * PAGE_SIZE} open issues and pull requests.` },
      ],
    };
  },
  readSnapshot,
};

export default github;
