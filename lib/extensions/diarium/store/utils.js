import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { InputError } from '../../../utils/errors.js';

/**
 * Read a task basename, returning the empty string for any other name.
 * Discovery and namespacing must agree. Only writers apply STORE_SLUG_RE.
 *
 * @param {string} file
 * @returns {string}
 */
export const slugOf = (file) => file.includes('/') ? '' : /^tasks-(.+)\.ya?ml$/.exec(file)?.[1] ?? '';

/**
 * Is there a directory at this path?
 *
 * `statSync` (not `lstatSync`): a symlink POINTING at a directory is a directory for our
 * purposes — people do symlink a store into place, and refusing that would be a different
 * wrong answer. `throwIfNoEntry: false` keeps the missing case a value rather than a throw.
 *
 * Anything else that goes wrong (a symlink loop, no permission) is neither yes nor no, so it is
 * an EREAD rather than a missing store.
 *
 * @param {string} path
 * @returns {boolean}
 * @throws {InputError} EREAD
 */
export function isDirectory (path) {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
  } catch (cause) {
    throw new InputError(`Cannot inspect ${path}: ${String(cause)}`, undefined, 'EREAD', { cause });
  }
}

/**
 * Resolve a path through symlinks, falling back to a plain resolve if it does not exist.
 *
 * @param {string} p
 * @returns {string}
 */
export function realpath (p) {
  try { return realpathSync(resolve(p)); } catch { return resolve(p); }
}
