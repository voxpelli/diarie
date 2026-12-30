import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';

import { nativeId } from 'diarie/extensions';

/** @import { ContributorContext, Coverage, DeclarationFact, EvidenceObservation, ExtensionPlugin } from 'diarie/extensions' */

const run = promisify(execFile);

const MAX_COMMITS = 5000;

/** `#1`, `owner/repo#1` or the address of an issue, which are the forms GitHub links. */
const ISSUE = String.raw`(?:https://github\.com/([\w.-]+/[\w.-]+)/issues/|([\w.-]+/[\w.-]+)?#)(\d+)`;
const NAME = String.raw`\x60?(?:${ISSUE.replaceAll('([', '(?:[').replace('(\\d', '(?:\\d')}\b|\w[\w./-]*)\x60?`;
const VERB = String.raw`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|completes)`;
const SEPARATOR = String.raw`(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)`;
// Leave the next verb for matchAll in e.g. "Fixes #12, closes #15".
const CLAIM = new RegExp(
  String.raw`\b(${VERB}):?\s+(${NAME}(?:${SEPARATOR}(?!${VERB}:?\s+${NAME})${NAME})*)`,
  'gi'
);
/** The words that work for any task. "Fix parser" is a title more often than a claim. */
const TASK_WORDS = new Set(['closes', 'fixes', 'completes']);
const ISSUE_ONLY = new RegExp(`^${ISSUE}$`);
const REVERTS = /\bThis reverts commit ([\da-f]{40,64})\b/g;

/**
 * An environment that points Git at this project alone, and keeps it from fetching anything.
 *
 * @returns {NodeJS.ProcessEnv}
 */
function gitEnvironment () {
  // A Git hook sets GIT_DIR and others, and they would win over the directory it is run in.
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  return {
    ...Object.fromEntries(inherited),
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_NO_LAZY_FETCH: '1',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };
}

/**
 * @param {string} root
 * @param {AbortSignal} signal
 * @param {string[]} args
 * @returns {Promise<string>}
 */
async function git (root, signal, ...args) {
  try {
    const { stdout } = await run('git', ['-C', resolve(root), '--no-pager', '--no-replace-objects', ...args], {
      cwd: dirname(process.execPath), env: gitEnvironment(), maxBuffer: 256 * 1024 * 1024, signal,
    });
    return stdout;
  } catch (cause) {
    const stderr = cause instanceof Error && 'stderr' in cause ? String(cause.stderr).trim() : '';
    const message = stderr || (cause instanceof Error ? cause.message : String(cause));
    throw Object.assign(new Error(`Cannot read the Git history: ${message}`, { cause }), { code: 'EGIT' });
  }
}

/**
 * A new repository's HEAD names a branch that has no commits, and `git log` calls that fatal. Anything
 * else wrong with HEAD is left for `git log` to report: unreadable is not empty.
 *
 * @param {string} root
 * @param {AbortSignal} signal
 * @returns {Promise<boolean>}
 */
async function isUnborn (root, signal) {
  /** @type {string|undefined} */
  let branch;
  try {
    const answer = await git(root, signal, 'symbolic-ref', '--quiet', 'HEAD');
    branch = answer.trim();
    await git(root, signal, 'show-ref', '--verify', '--quiet', branch);
    return false;
  } catch (err) {
    // Without a branch it is a detached HEAD, which always names a commit.
    if (isQuietNo(err)) return branch !== undefined;
    throw err;
  }
}

/**
 * Git's way of answering no, as opposed to failing: status 1 and nothing to say.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isQuietNo (err) {
  const cause = err instanceof Error ? err.cause : undefined;
  return cause instanceof Error && 'code' in cause && cause.code === 1 && 'stderr' in cause && !cause.stderr;
}

/**
 * @typedef Commit
 * @property {string} hash
 * @property {string|undefined} date
 * @property {string} subject
 * @property {string} message
 */

/**
 * The day in UTC, since that is what a tracker says about its issues. A commit can claim any time at
 * all, also one that no calendar has.
 *
 * @param {string} seconds
 * @returns {string|undefined}
 */
function dayOf (seconds) {
  const time = new Date(Number(seconds) * 1000);
  const day = Number.isNaN(time.getTime()) ? '' : time.toISOString().slice(0, 10);
  return /^\d{4}-/.test(day) ? day : undefined;
}

/**
 * @param {string} root
 * @param {AbortSignal} signal
 * @returns {Promise<{commits:Commit[],missing:string|undefined}>}
 */
async function readHistory (root, signal) {
  const shallow = await git(root, signal, 'rev-parse', '--is-shallow-repository');
  if (await isUnborn(root, signal)) return { commits: [], missing: undefined };

  const log = await git(
    root, signal, 'log', '-z', `--max-count=${MAX_COMMITS + 1}`, '--no-show-signature', '--no-notes', '--no-color', '--no-patch',
    '--encoding=UTF-8', '--format=%H%n%ct%n%B', 'HEAD', '--'
  );
  const commits = log.split('\0').filter(Boolean).map(record => {
    const [hash = '', seconds = '', ...lines] = record.split('\n');
    return { hash, date: dayOf(seconds), subject: lines[0] ?? '', message: lines.join('\n') };
  });
  if (commits.length > MAX_COMMITS) {
    return { commits: commits.slice(0, MAX_COMMITS), missing: `only the latest ${MAX_COMMITS} commits were read` };
  }
  return { commits, missing: shallow.trim() === 'true' ? 'this is a shallow clone' : undefined };
}

/**
 * The default branch as the remote last had it. Git notes which it is when it clones, but not when a
 * CI job fetches a single commit.
 *
 * @param {string} root
 * @param {AbortSignal} signal
 * @returns {Promise<string|undefined>}
 */
async function defaultBranch (root, signal) {
  const listed = await git(root, signal, 'for-each-ref', '--format=%(refname)%00%(symref)', 'refs/remotes');
  const refs = new Map(listed.split('\n').filter(Boolean).map(line => {
    const [name = '', target = ''] = line.split('\0');
    return [name, target];
  }));
  // Issues are where a fork came from, so it is that branch which closes them.
  for (const remote of ['upstream', 'origin']) {
    const named = refs.get(`refs/remotes/${remote}/HEAD`);
    if (named && refs.has(named)) return named;
    const [usual, ...others] = ['main', 'master'].map(name => `refs/remotes/${remote}/${name}`).filter(name => refs.has(name));
    if (usual && !others.length) return usual;
  }
}

/**
 * @param {string} root
 * @param {AbortSignal} signal
 * @returns {Promise<Set<string>|undefined>} Commits that the default branch does not have, if that can be known.
 */
async function unmergedCommits (root, signal) {
  const branch = await defaultBranch(root, signal);
  if (branch === undefined) return;
  try {
    await git(root, signal, 'merge-base', 'HEAD', branch);
  } catch (err) {
    // They share nothing here, which in a shallow clone may only mean that it ends too soon.
    if (isQuietNo(err)) return;
    throw err;
  }
  const listed = await git(root, signal, 'rev-list', `--max-count=${MAX_COMMITS}`, 'HEAD', `^${branch}`, '--');
  return new Set(listed.split('\n').filter(Boolean));
}

/**
 * @param {string} message
 * @param {ReadonlyMap<string, DeclarationFact['key'][]>} names
 * @returns {Set<string>} What it says it completes. Whether that is a task is for the caller to find out.
 */
function claimedIds (message, names) {
  /** @type {Set<string>} */
  const ids = new Set();
  for (const [, verb = '', list = ''] of message.matchAll(CLAIM)) {
    for (const word of list.split(/\s*[&,]\s*|\s+/)) {
      // A period can end a sentence or be part of an ID. Quoted IDs are literal.
      const quoted = word.startsWith('`') && word.endsWith('`');
      const id = quoted ? word.slice(1, -1) : (names.has(word) ? word : word.replace(/\.+$/, ''));
      const issue = ISSUE_ONLY.exec(id);
      if (issue) {
        const [, linked, named, number] = issue;
        const repository = linked ?? named;
        // GitHub does not care about case, and neither do the names it is compared with.
        ids.add(`${repository === undefined ? '' : `${repository.toLowerCase()}/`}#${number}`);
      } else if (id && id.toLowerCase() !== 'and' && TASK_WORDS.has(verb.toLowerCase())) {
        ids.add(id);
      }
    }
  }
  return ids;
}

/**
 * Commits that still stand, newest first, so a revert is met before what it reverts. A revert says
 * nothing itself: its subject quotes the one it undoes. Undoing a revert leaves the first one standing.
 *
 * @param {Commit[]} commits
 * @returns {Commit[]}
 */
function standing (commits) {
  /** @type {Set<string>} */
  const reverted = new Set();
  return commits.filter(({ hash, message, subject }) => {
    if (reverted.has(hash)) return false;
    const undone = [...message.matchAll(REVERTS)].flatMap(([, target]) => target ?? []);
    for (const target of undone) reverted.add(target);
    return undone.length === 0 && !/^(?:Revert|Reapply) "/.test(subject);
  });
}

/**
 * @param {ContributorContext['facts']} facts
 * @returns {Map<string, DeclarationFact['key'][]>} Tasks by full ID and, where meaningful in this project, short ID.
 */
function tasksByName (facts) {
  /** @type {Map<string, DeclarationFact['key'][]>} */
  const names = new Map();
  for (const fact of facts) {
    if (fact.kind !== 'declaration') continue;
    const { id, namespace } = fact.key;
    const isIssue = id.startsWith('#');
    const full = `${isIssue ? namespace.toLowerCase() : namespace}/${id}`;
    for (const name of fact.qualifiedOnly ? [full] : [full, id]) {
      const keys = names.get(name) ?? [];
      if (!keys.some(key => key.id === id && key.namespace === namespace)) names.set(name, [...keys, fact.key]);
    }
  }
  return names;
}

/** @type {ExtensionPlugin} */
const extension = {
  name: 'git',
  displayName: 'Git',
  description: 'Commits that say they complete a task that is still open.',
  url: 'https://github.com/voxpelli/diarie/tree/main/packages/diarie-git#readme',
  how () {
    return {
      covers: [
        'Finds commits, reachable from HEAD, that say they close, fix or complete a task that is still open.',
        'Reads "Closes <id>", "Fixes <id>" and "Completes <id>" anywhere in a commit message.',
        'Reads "Fixes #1" for local issues. Use "Fixes owner/repo#1" for GitHub issues in other repositories.',
      ],
      limitations: [
        { description: 'whether the work is done. A commit message is a claim, so look before you close a task.' },
        { description: 'merges since the last fetch, or when the default branch cannot be compared.' },
        { description: 'which task a short ID names when several trackers share it. Use namespace/id.' },
        { description: 'abbreviated IDs, such as "-b" in "Closes task-a, -b".' },
        { description: `history beyond the latest ${MAX_COMMITS} commits, or outside a shallow clone.` },
      ],
    };
  },
  async contribute ({ facts, root, signal }) {
    const names = tasksByName(facts);
    const { commits, missing } = await readHistory(root, signal);
    const gaps = new Set(missing === undefined ? [] : [missing]);
    const unmerged = commits.length ? await unmergedCommits(root, signal) : undefined;
    /** @type {EvidenceObservation[]} */
    const observations = [];
    /** @type {string[]} */
    const messages = [];
    for (const { date, hash, message, subject } of standing(commits)) {
      /** @type {Set<string>} */
      const seen = new Set();
      for (const name of claimedIds(message, names)) {
        const [about, ...others] = names.get(name) ?? [];
        if (!about) continue;
        if (others.length) {
          gaps.add('some claims name more than one possible task');
          const choices = [about, ...others].map(key => `${key.namespace}/${key.id}`).join(' or ');
          messages.push(`Commit ${hash.slice(0, 10)} says it completes ${name}, which could be ${choices}`);
          continue;
        }
        const id = nativeId(`${hash}:${about.namespace}/${about.id}`);
        if (seen.has(id)) continue;
        seen.add(id);
        observations.push({
          kind: 'observation',
          role: 'evidence',
          nativeId: id,
          about,
          payload: { claim: 'completes', title: subject, ...(date !== undefined && { date }), ...(unmerged && { merged: !unmerged.has(hash) }) },
          at: { revision: hash },
        });
      }
    }
    const issues = new Set(facts.flatMap(fact => fact.kind === 'declaration' && 'url' in fact.at ? `${fact.key.namespace}/${fact.key.id}` : []));
    if (!unmerged && observations.some(({ about }) => issues.has(`${about.namespace}/${about.id}`))) {
      gaps.add('the merge status of commits about issues is unknown');
      messages.push('Cannot compare HEAD with the default branch. Check the remote HEAD and the available history');
    }
    /** @type {Coverage} */
    const coverage = {
      scope: 'the Git history of HEAD',
      claim: 'commits that say they complete a task',
      ...(gaps.size ? { state: 'partial', reason: [...gaps].join(', ') } : { state: 'complete' }),
    };
    return { observations, coverage: [coverage], ...(messages.length && { messages }) };
  },
};

export default extension;
