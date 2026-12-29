import { resolveProject } from '../project.js';
import { InputError } from '../utils/errors.js';

/** @import { AnyFlags, TypedFlags } from 'peowly' */
/** @import { ResolvedProject, Selection } from '../project.js' */

/** For every command that reads a project. The file names are its positional arguments. */
export const projectFlags = /** @satisfies {AnyFlags} */ ({
  root: {
    description: 'Project root (default: DIARIUM_ROOT, or found from the cwd and upward)',
    listGroup: 'Project options',
    type: 'string',
  },
  extension: {
    description: 'Also use an extension: foo for the package diarie-foo (repeatable)',
    listGroup: 'Project options',
    multiple: true,
    type: 'string',
  },
  only: {
    description: 'Use exactly this extension, such as roadmap (repeatable)',
    listGroup: 'Project options',
    multiple: true,
    type: 'string',
  },
  extensions: {
    description: 'Use the extensions in diarie.config.json',
    'default': true,
    listGroup: 'Project options',
    type: 'boolean',
  },
});

export const projectUsage = '[<file>...] [--extension <name>] [--only <name>] [--no-extensions]';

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
