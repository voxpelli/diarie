import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { isPresent } from '../../../utils/files.js';
import { TASKS_DIR } from '../schema.js';
import { NoStoreError } from './errors.js';
import { legacyTrackerDirIn, trackerDirIn } from './root.js';
import { slugOf } from './utils.js';

/**
 * List the `tasks-<slug>.yml` and `tasks-<slug>.yaml` files under a resolved root.
 *
 * An absent `tasks/` dir is an EMPTY store, not a missing one — but an absent STORE is
 * missing, and this function must say so rather than return an empty list.
 *
 * That distinction used to be free: the store directory was a constant, so `resolveRoot`
 * having proven the root was the whole guarantee. With the pair it is re-derived here, which
 * makes this function partial — and it is a PUBLIC export, so nothing stops a consumer
 * calling it on a root that was never resolved. Returning `{names: []}` for one would print
 * a clean empty backlog for a project whose store was never found: this package's founding
 * defect, reintroduced through the one function that stopped being total.
 *
 * @param {string} root
 * @returns {Promise<{ tasksDir: string, names: string[], ignored: string[] }>}
 * @throws {NoStoreError} when `root` holds no store (it was not resolved by `resolveRoot`)
 * @throws {TwoStoresError} when it holds both
 */

export async function listTaskFiles (root) {
  // RESOLVE FIRST, then look. `NoStoreError`'s legacy branch spells out a `git mv` with the
  // legacy path on one side and `from` on the other, and it is only pasteable if BOTH are
  // absolute — this is a public export, so `root` may well arrive relative.
  const from = resolve(root);
  const store = trackerDirIn(from);

  if (!store) {
    throw new NoStoreError(from, false, legacyTrackerDirIn(from)?.path);
  }

  const tasksDir = join(store.path, TASKS_DIR);
  // `isPresent`, NOT the `isDirectory` check `trackerDirIn` uses, and the asymmetry is
  // deliberate. There, a non-directory must not pass as a store — passing means a confident
  // empty backlog. Here, an absent `tasks/` is already a legal empty store, so tightening this
  // to `isDirectory` would make a FILE named `tasks` return `{names: []}` — silently empty,
  // from a store that is plainly broken. As written, `readdir` throws ENOTDIR and the failure
  // is loud. Same one-word change; opposite consequence, because the fallthrough differs.
  // NOT `existsSync` either: it answers no for a broken link, which is that same silent empty.
  const entries = isPresent(tasksDir) ? await readdir(tasksDir) : [];

  /** @type {string[]} */
  const names = [];
  /** @type {string[]} */
  const ignored = [];
  for (const entry of entries) {
    if (slugOf(entry)) names.push(entry);
    else if (!entry.startsWith('.')) ignored.push(entry);
  }
  return { tasksDir, names, ignored };
}

/**
 * The ONE sentence both readers say about a dropped file.
 *
 * Shared so `ready`/`stats` (via the loader) and `validate` cannot drift: they report the
 * same fact one directory apart, and for a while they disagreed about whether it was worth
 * mentioning at all. Worded like the loader's other drop warnings — name the CONSEQUENCE,
 * not just the fact — because `tasks_typo.yml` and an unparseable `tasks-typo.yml` cost the
 * reader exactly the same rows, and one being loud while the other was silent was
 * indefensible on this codebase's own terms.
 *
 * FALSE POSITIVES ARE ACCEPTED, DELIBERATELY. A `README.md`, a `tasks-backlog.yml~`, a
 * `.bak`, an `archive/` subdirectory — all of these are reported, and `ready --strict` will
 * refuse the store for them. That is the trade: the alternative is classifying by filename
 * shape, a guard whose key is not the thing being guarded, and one that still misses
 * `taskss-backlog.yml`. The escape hatch is a dot prefix, which is why the message says so.
 *
 * @param {string[]} ignored
 * @returns {string}
 */
export function ignoredTaskFilesMessage (ignored) {
  return `tasks/ holds ${ignored.length} file(s) not matching tasks-*.yml or tasks-*.yaml — nothing reads them, so any rows in them are MISSING from every count and every partition (prefix a name with a dot to keep it and be ignored): ${ignored.join(', ')}`;
}
