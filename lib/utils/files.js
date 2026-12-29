import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { InputError } from './errors.js';

/**
 * Whether there is anything at this path. Unlike `existsSync()` this is true for a broken link. What
 * it should lead to is missing, which is not the same as nobody having asked for it.
 *
 * @param {string} path
 * @returns {boolean}
 * @throws {InputError} EREAD when it cannot be known.
 */
export function isPresent (path) {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch (cause) {
    // Something that is not a directory has nothing in it.
    if (isErrorWithCode(cause) && cause.code === 'ENOTDIR') return false;
    throw new InputError(`Cannot inspect ${path}: ${String(cause)}`, undefined, 'EREAD', { cause });
  }
}

/**
 * A worktree has a file at `.git`, a checkout a directory with a HEAD. An empty
 * or unreadable marker stops discovery without making its parent the project.
 *
 * @param {string} dir
 * @returns {'checkout'|'marker'|undefined}
 */
export function gitBoundary (dir) {
  const marker = join(dir, '.git');
  try {
    const info = lstatSync(marker, { throwIfNoEntry: false });
    if (!info) return;
    return info.isFile() || existsSync(join(marker, 'HEAD')) ? 'checkout' : 'marker';
  } catch {
    return 'marker';
  }
}
