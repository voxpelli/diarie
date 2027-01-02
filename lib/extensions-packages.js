/**
 * Finding extension packages. A name in a committed config file decides what code runs, so a name is
 * all it may be, and never a path.
 */

import { realpathSync } from 'node:fs';
import { dirname, sep } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';
import { loadPlugins } from 'plugin-importer';

import { gitBoundary } from './utils/files.js';

const PREFIX = 'diarie';
const SEGMENT = '[a-z0-9~][a-z0-9._~-]*';
const UNSCOPED = new RegExp(`^${SEGMENT}$`);
const SCOPE = new RegExp(`^@${SEGMENT}$`);
const SCOPED = new RegExp(`^@${SEGMENT}/${SEGMENT}$`);

/** @type {ReadonlyMap<string, string>} */
export const builtIns = new Map([
  ['diarium', './extensions/diarium/index.js'],
  ['roadmap', './extensions/roadmap/index.js'],
  ['hello-world', './extensions/hello-world/index.js'],
]);

/**
 * Use the same key for every spelling of a package. A built-in such as
 * roadmap is distinct from a package explicitly named diarie-roadmap.
 * Keep invalid names intact so the loader can report the original input.
 *
 * @param {string} name
 * @returns {string}
 */
export function extensionKey (name) {
  return builtIns.has(name) ? name : extensionPackage(name) ?? name;
}

/**
 * An extension is named by what follows `diarie-`, or by the scope it is published in. So `foo`
 * is the package `diarie-foo` and `@me` is `@me/diarie`. A name with a scope and a slash is a package name already.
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
  /** @type {string[]} */
  const directories = [];
  for (let dir = root; ; dir = dirname(dir)) {
    directories.push(dir);
    const boundary = gitBoundary(dir);
    if (boundary) return boundary === 'checkout' ? directories : [root];
    if (dirname(dir) === dir) return [root];
  }
}

/** The directory Diarie is installed in, so the one that holds its `node_modules`, or its own checkout. */
const [INSTALLED_IN] = dirname(import.meta.dirname).split(`${sep}node_modules${sep}`);

/**
 * @param {string} root
 * @returns {boolean}
 */
export function isInstalledInProject (root) {
  return INSTALLED_IN !== undefined && searchDirectories(realpathSync(root)).includes(INSTALLED_IN);
}

/**
 * Looks in the project first, then beside Diarie, so that both a local and a global install work.
 *
 * @param {string} packageName
 * @param {string|undefined} root Left out to look only beside Diarie.
 * @returns {Promise<unknown>} The module, or nothing when the package is not installed.
 */
export async function importExtensionPackage (packageName, root) {
  for (const cwd of root === undefined ? [] : searchDirectories(root)) {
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
