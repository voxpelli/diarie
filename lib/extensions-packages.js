/**
 * Finding extension packages. A name in a committed config file decides what code runs, so a name is
 * all it may be: never a path, and always a package that says it is made for Diarie.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';
import { loadPlugins } from 'plugin-importer';

const PREFIX = 'diarie';
const SEGMENT = '[a-z0-9~][a-z0-9._~-]*';
const UNSCOPED = new RegExp(`^${SEGMENT}$`);
const SCOPE = new RegExp(`^@${SEGMENT}$`);
const SCOPED = new RegExp(`^@${SEGMENT}/${PREFIX}(?:-${SEGMENT})?$`);
/** Without dots, so that `diarie-notes.md` and `@notes.md` are still files. */
const SOURCE = new RegExp(`^(?:${PREFIX}-[a-z0-9-]+|@[a-z0-9][a-z0-9-]*(?:/${PREFIX}(?:-[a-z0-9-]+)?)?)$`);

/**
 * An extension is named by what follows `diarie-`, or by the scope it is published in. So `foo`
 * is the package `diarie-foo` and `@me` is `@me/diarie`. A package name in full is always itself.
 *
 * Checked here because `plugin-importer` accepts paths, and lets `diarie-x/../evil` through as `evil`.
 *
 * @param {string} name
 * @returns {string|undefined} Nothing when it cannot name an extension package.
 */
export function extensionPackage (name) {
  if (SCOPED.test(name)) return name;
  if (SCOPE.test(name)) return `${name}/${PREFIX}`;
  if (!UNSCOPED.test(name)) return;
  return name.startsWith(`${PREFIX}-`) ? name : `${PREFIX}-${name}`;
}

/**
 * A source is otherwise a file, so a short name such as `foo` is not enough. A scope is. A directory
 * with such a name can be given as `./@me`.
 *
 * @param {string} source
 * @returns {boolean}
 */
export function isPackageSource (source) {
  return SOURCE.test(source);
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isNotFound (err) {
  // Only the lookup itself. A module missing INSIDE the package sits deeper in the chain.
  return err instanceof Error && isErrorWithCode(err.cause) && err.cause.code === 'MODULE_NOT_FOUND';
}

/**
 * @param {unknown} err
 * @returns {boolean}
 */
function isOutsideDirectory (err) {
  return err instanceof Error && err.message.startsWith('Path traversal detected');
}

/**
 * The project and the directories around it, up to its repository root. A monorepo keeps shared
 * dependencies there. Outside a repository only the project itself is looked in, since a directory
 * above it may belong to someone else.
 *
 * @param {string} root
 * @returns {string[]}
 */
function searchDirectories (root) {
  const directories = [];
  for (let dir = root; ; dir = dirname(dir)) {
    directories.push(dir);
    if (existsSync(join(dir, '.git'))) return directories;
    if (dirname(dir) === dir) return [root];
  }
}

/**
 * Looks in the project first, then beside Diarie, so that both a local and a global install work.
 *
 * @param {string} packageName
 * @param {string} root
 * @returns {Promise<unknown>} The module, or nothing when the package is not installed.
 */
export async function importExtensionPackage (packageName, root) {
  for (const cwd of searchDirectories(root)) {
    /** @type {unknown} */
    let found;
    try {
      await loadPlugins(module => {
        found = module;
        return {};
      }, { cwd })(packageName);
      return found;
    } catch (err) {
      if (isNotFound(err)) break;
      if (!isOutsideDirectory(err)) throw err;
    }
  }
  try {
    return await import(packageName);
  } catch (err) {
    if (isErrorWithCode(err) && err.code === 'ERR_MODULE_NOT_FOUND' && String(err).includes(`'${packageName}'`)) return;
    throw err;
  }
}
