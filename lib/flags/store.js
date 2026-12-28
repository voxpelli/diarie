/**
 * Store-location flags — shared by every command that reads a store.
 *
 * `requireRoot` is deliberately NOT named `validateStoreFlags`: it touches the
 * filesystem (it searches upward for the store), so it is a resolution seam, not a
 * pure validator. The pure ones are `validateFilterFlags` and `validateStaleFlags`;
 * do not hold this up as an example of that pattern.
 */

import { TRACKER_DIR } from '../schema.js';
import { resolveRoot } from '../store.js';

export const storeFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  root: {
    description: `Project root holding ${TRACKER_DIR}/ (default: search upward from cwd)`,
    listGroup: 'Store options',
    type: 'string',
  },
});

export const requireRoot = /** @param {string|undefined} root */ root => resolveRoot({ root });
