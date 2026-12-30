/**
 * index.js — diarie's public library surface.
 *
 * The node-cli-template this package follows is bin-only ("consumers never import
 * the CLI as a library"), but diarie is a library-with-a-bin: a consuming project's
 * own tooling imports these pure functions directly rather than shelling out to the
 * binary and parsing its stdout — validators, migration probes, and test suites all
 * want the computation, not the rendering. Hence `exports` alongside `bin`.
 *
 * `./schema` is exported as its own subpath because it is THE AUTHORITY — the
 * one definition of the source-neutral task vocabulary and readiness semantics.
 * YAML store names and paths deliberately live in the diarium extension instead.
 */

export * from './schema.js';
export {
  attentionLine, blockedLine, formatStats, line,
} from './ready.js';
export { computeReady, computeStats, filterProject } from './project-compute.js';
export { lintTaskFiles } from './validate.js';
export {
  listTaskFiles,
} from './extensions/diarium/store/list-task-files.js';
export {
  loadedTaskToTask, loadTasks, loadTasksWithWarnings,
} from './extensions/diarium/store/load-tasks.js';
export {
  NoStoreError, PluginStoreError, TwoStoresError,
} from './extensions/diarium/store/errors.js';
export { resolveInitRoot } from './extensions/diarium/store/init.js';
export {
  resolveRoot, trackerDirIn,
} from './extensions/diarium/store/root.js';
export { slugOf } from './extensions/diarium/store/utils.js';
// `nsId` is NOT re-exported here — it comes from `export * from './schema.js'` above,
// which is now its only home. It used to live in store.js as a second copy of the rule.
export { InputError } from './utils/errors.js';
export { loadProject } from './project.js';
export { howProject } from './how.js';
export { lintProject } from './lint.js';
export { reconcileProject } from './reconcile.js';
