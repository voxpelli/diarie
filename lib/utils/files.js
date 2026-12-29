import { lstatSync } from 'node:fs';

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
