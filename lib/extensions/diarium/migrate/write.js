import { dirname, join, resolve } from 'node:path';
import {
  accessSync, constants, copyFileSync, linkSync, lstatSync, mkdirSync, renameSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { isErrorWithCode } from '@voxpelli/typed-utils';

import { InputError } from '../../../utils/errors.js';
import { INIT_LOCK } from '../schema.js';
import { legacyTrackerDirIn, trackerDirIn } from '../store/root.js';

/** @import { TrackerDir } from '../schema.js' */

/**
 * Prepare every output before touching the live files. The same lock as
 * init keeps two creators from installing opposite forms of the store.
 * A fresh store takes one rename. A redo retains files we did not emit,
 * so it needs per-file replacements and a way to undo them.
 *
 * @param {string} root
 * @param {TrackerDir} name
 * @param {(() => Promise<void>) | undefined} validateRedo Validate the combined store under the lock for a redo.
 * @param {Array<[string, string | Buffer]>} outputs Store-prefixed relative paths.
 * @param {{name:string, data:object}} [report] A new file alongside the store.
 */
export async function writeMigration (root, name, validateRedo, outputs, report) {
  const lock = join(root, INIT_LOCK);
  const next = join(lock, 'next');
  const previous = join(lock, 'previous');
  let held = false;
  let preserve = false;
  /** @type {Array<() => void>} */
  const undo = [];
  try {
    mkdirSync(root, { recursive: true });
    mkdirSync(lock, { mode: 0o700 });
    held = true;

    const current = trackerDirIn(root);
    if ((validateRedo ? current?.name !== name : current) || legacyTrackerDirIn(root)) {
      throw new InputError('The store changed during migration. Check the project and run again.', undefined, 'EEXIST');
    }

    // A redo must keep the store and each output directory under this root.
    // The final file check below cannot detect a linked parent directory.
    if (validateRedo) {
      const directories = new Set([name, ...outputs.map(([path]) => dirname(path))]);
      for (const dir of directories) {
        if (lstatSync(join(root, dir), { throwIfNoEntry: false })?.isSymbolicLink()) {
          throw new InputError(`Cannot write through a linked directory: ${dir}`, 'Nothing has been written to the store.', 'EWRITE');
        }
      }
    }

    // A competing migration may have committed new dependencies since preflight.
    if (validateRedo) await validateRedo();

    /** @type {Array<{target:string, staged:string, backup?:string}>} */
    const files = [];
    for (const [path, content] of outputs) {
      const target = resolve(root, path);
      const staged = join(next, path);
      const original = lstatSync(target, { throwIfNoEntry: false });
      if (original && !original.isFile()) {
        throw new InputError(`Cannot replace ${path}. Expected a regular file.`, 'Nothing has been written to the store.', 'EWRITE');
      }
      mkdirSync(dirname(staged), { recursive: true });
      writeFileSync(staged, content, { flag: 'wx', mode: original?.mode });
      if (original) {
        accessSync(target, constants.W_OK);
        const backup = join(previous, path);
        mkdirSync(dirname(backup), { recursive: true });
        copyFileSync(target, backup);
        files.push({ target, staged, backup });
      } else {
        files.push({ target, staged });
      }
    }

    if (report) {
      // Publish a complete file exclusively. A redo never replaces evidence
      // from another import, even if a concurrent writer used the same name.
      const staged = join(lock, 'report');
      const target = join(root, report.name);
      writeFileSync(staged, JSON.stringify(report.data, undefined, 2) + '\n', { flag: 'wx', mode: 0o600 });
      try {
        linkSync(staged, target);
      } catch (cause) {
        if (isErrorWithCode(cause) && cause.code === 'EEXIST') {
          throw new InputError(`Report already exists: ${target}`, 'Choose a new --report name.', 'EEXIST', { cause });
        }
        throw cause;
      }
      undo.push(() => rmSync(target));
    }
    if (!validateRedo) {
      renameSync(join(next, name), join(root, name));
      return;
    }
    for (const { backup, staged, target } of files) {
      const directory = dirname(target);
      if (mkdirSync(directory, { recursive: true })) undo.push(() => rmdirSync(directory));
      renameSync(staged, target);
      undo.push(backup ? () => renameSync(backup, target) : () => rmSync(target));
    }
  } catch (cause) {
    if (!held && isErrorWithCode(cause) && cause.code === 'EEXIST') {
      throw new InputError(`${lock} is already held — another initialization is in progress`, undefined, 'EEXIST', { cause });
    }
    for (const restore of undo.toReversed()) {
      try {
        restore();
      } catch {
        // Keep backups available if a second I/O error prevents restoration.
        preserve = true;
      }
    }
    if (cause instanceof InputError) throw cause;
    throw new InputError(
      `Cannot write the import: ${cause instanceof Error ? cause.message : String(cause)}`,
      preserve
        ? `Restoration failed. Check the store and the backups in ${previous} before retrying.`
        : 'No imported files were left in the store.',
      'EWRITE', { cause }
    );
  } finally {
    if (held && !preserve) rmSync(lock, { recursive: true, force: true });
  }
}
