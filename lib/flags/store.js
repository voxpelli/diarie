import { resolveProject } from '../project.js';

/** @import { AnyFlags, TypedFlags } from 'peowly' */

export const storeFlags = /** @satisfies {AnyFlags} */ ({
  root: {
    description: 'Project root for the new store (default: DIARIUM_ROOT or cwd; no upward search)',
    listGroup: 'Store options',
    type: 'string',
  },
});

export const projectFlags = /** @satisfies {AnyFlags} */ ({
  root: {
    description: 'Project root (default: source root hint or cwd; upward search only without --source)',
    listGroup: 'Store options',
    type: 'string',
  },
  source: {
    description: 'Markdown file, diarium, liggare or an extension package (repeatable)',
    multiple: true,
    type: 'string',
  },
});

/**
 * @param {TypedFlags<typeof projectFlags>} opts
 * @returns {ReturnType<typeof resolveProject>}
 */
export async function requireRoot (opts) {
  return resolveProject({ root: opts.root, sources: opts.source });
}
