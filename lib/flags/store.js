import { resolveProject } from '../project.js';

export const storeFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  root: {
    description: 'Project root (default: search upward from cwd)',
    listGroup: 'Store options',
    type: 'string',
  },
});

export const projectFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  root: {
    description: 'Project root (default: search upward from cwd)',
    listGroup: 'Store options',
    type: 'string',
  },
  source: {
    description: 'Markdown file, liggare or diarium (repeatable)',
    multiple: true,
    type: 'string',
  },
});

/**
 * @param {import('peowly').TypedFlags<typeof projectFlags>} opts
 * @returns {ReturnType<typeof resolveProject>}
 */
export async function requireRoot (opts) {
  return resolveProject({ root: opts.root, sources: opts.source });
}
