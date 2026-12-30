import { resolveProject } from '../project.js';
import { InputError } from '../utils/errors.js';

/** @import { AnyFlags, TypedFlags } from 'peowly' */
/** @import { ResolvedProject, Selection } from '../project.js' */

/** For every command that reads a project. The file names are its positional arguments. */
export const projectFlags = /** @satisfies {AnyFlags} */ ({
  root: {
    description: 'Read this project directory directly, skipping root discovery',
    listGroup: 'Project options',
    type: 'string',
  },
  extension: {
    description: 'Add an extension, e.g. foo for diarie-foo (repeatable)',
    listGroup: 'Project options',
    multiple: true,
    type: 'string',
  },
  only: {
    description: 'Read only the named extensions, e.g. roadmap (repeatable)',
    listGroup: 'Project options',
    multiple: true,
    type: 'string',
  },
  extensions: {
    description: 'Read diarie.config.json unless files are named',
    'default': true,
    listGroup: 'Project options',
    type: 'boolean',
  },
});

export const projectUsage = '[--root <dir>] [--only <name> | [<file>...] [--extension <name> | --no-extensions]]';

/**
 * @param {TypedFlags<typeof projectFlags>} flags
 * @param {readonly string[]} files
 * @returns {Selection}
 */
export function selectionFrom ({ extension, extensions, only, root }, files) {
  if (!extensions && extension?.length) {
    throw new InputError('--extension and --no-extensions cannot be combined. To name everything to use, write --only', undefined, 'EUSAGE');
  }
  return { config: extensions, extensions: extension, files, only, root };
}

/**
 * @param {TypedFlags<typeof projectFlags>} flags
 * @param {readonly string[]} files
 * @returns {Promise<ResolvedProject>}
 */
export async function requireProject (flags, files) {
  return resolveProject(selectionFrom(flags, files));
}
