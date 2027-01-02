import { existsSync, lstatSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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

/**
 * Reject invalid byte sequences before a replacement character can change a
 * task, path or ID. NUL also catches ordinary UTF-16 text without a BOM.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeUtf8 (bytes) {
  /** @type {string} */
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new Error('Expected valid UTF-8 text', { cause });
  }
  if (text.includes('\0')) throw new Error('Expected UTF-8 text without NUL characters');
  return text;
}

/**
 * Proposed Markdown can contain characters introduced by JSON escapes
 * after byte decoding. Refuse anything a later read would reject or change.
 *
 * @param {string} text
 * @returns {string}
 */
export function roundTripUtf8 (text) {
  const decoded = decodeUtf8(Buffer.from(text, 'utf8'));
  if (decoded !== text.replace(/^\uFEFF/, '')) throw new Error('Expected text representable as UTF-8 without replacement');
  return decoded;
}

/**
 * @param {string} path
 * @param {AbortSignal|undefined} [signal]
 * @returns {Promise<string>}
 */
export async function readUtf8 (path, signal) {
  return decodeUtf8(await readFile(path, { signal }));
}
