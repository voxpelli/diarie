import { resolveProject } from '../project.js';

export const storeFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  root: {
    description: 'Project root (default: search upward from cwd)',
    listGroup: 'Store options',
    type: 'string',
  },
});

export const projectFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  ...storeFlags,
  source: { type: 'string', multiple: true, description: 'Markdown file, liggare or diarium (repeatable)' },
});

/**
 * @param {import('peowly').TypedFlags<typeof projectFlags>} opts
 * @returns {ReturnType<typeof resolveProject>}
 */
export function requireRoot (opts) {
  return resolveProject({ root: opts.root, sources: opts.source });
}
