import { TRACKER_LABEL } from './schema.js';
import { NoStoreError } from './store/errors.js';
import { loadedTaskToTask, loadTasksWithWarnings } from './store/load-tasks.js';
import { validateStore } from './validate.js';
import {
  assertNotPluginsOwnStore, hasStore, legacyTrackerDirIn, rootFromEnv,
} from './store/root.js';

/**
 * @param {string} root
 * @returns {Promise<Extract<import('../../extensions.js').SourceData, {kind:'graph'}>>}
 */
async function readGraph (root) {
  const { tasks, warnings } = await loadTasksWithWarnings(root);
  const validation = await validateStore(root);
  return {
    kind: 'graph',
    tasks: tasks.map(task => loadedTaskToTask(task)),
    warnings,
    validation,
  };
}

/** @type {import('../../extensions.js').SourceExtension} */
const diarium = {
  name: 'Diarium',
  detect ({ root, rootOrigin }) {
    if (!hasStore(root)) {
      const legacy = legacyTrackerDirIn(root);
      if (legacy) throw new NoStoreError(root, false, legacy.path);
      return false;
    }
    if (rootOrigin === 'discovered') assertNotPluginsOwnStore(root);
    return true;
  },
  readSource: ({ root }) => readGraph(root),
  lintTasks: ({ root }) => validateStore(root),
  rootHint: () => rootFromEnv(),
  how () {
    return {
      covers: [
        `Reads the explicit task graph in ${TRACKER_LABEL}`,
        'Uses task status, dependencies, and parent relationships to determine readiness.',
      ],
      limitations: [],
    };
  },
};

export default diarium;
