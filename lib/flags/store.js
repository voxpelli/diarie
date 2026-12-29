/** @import { AnyFlags } from 'peowly' */

export const storeFlags = /** @satisfies {AnyFlags} */ ({
  root: {
    description: 'Project root for the new store (default: DIARIUM_ROOT or cwd; no upward search)',
    listGroup: 'Store options',
    type: 'string',
  },
});
