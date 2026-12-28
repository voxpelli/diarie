import { TRACKER_LABEL } from './schema.js';
import { NoStoreError } from './store/errors.js';
import { loadedTaskToTask, loadTasksWithWarnings } from './store/load-tasks.js';
import { validateStore } from './validate.js';
import {
  assertNotPluginsOwnStore, hasStore, legacyTrackerDirIn, rootFromEnv,
} from './store/root.js';

/**
 * @param {string} root
 * @param {boolean} [includeLoaderWarnings]
 * @returns {Promise<import('../../extensions-contract-types.js').Snapshot>}
 */
async function readSnapshot (root, includeLoaderWarnings = true) {
  const { tasks, warnings } = await loadTasksWithWarnings(root);
  const validation = await validateStore(root);
  /** @type {import('../../extensions-contract-types.js').Fact[]} */
  const facts = [];
  const diagnostics = [
    ...(includeLoaderWarnings
      ? warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_NORMALIZED', message }))
      : []),
    ...validation.errors.map(message => ({ severity: /** @type {const} */ ('error'), code: 'DIARIUM_INVALID', message })),
    ...validation.warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_WARNING', message })),
    ...validation.notices.map(message => ({ severity: /** @type {const} */ ('notice'), code: 'DIARIUM_NOTICE', message })),
  ];
  for (const loaded of tasks) {
    const task = loadedTaskToTask(loaded);
    const slash = task.id.indexOf('/');
    const namespace = task.id.slice(0, slash);
    const id = task.id.slice(slash + 1);
    const at = {
      file: loaded._file ?? `tasks-${loaded._slug}.yml`,
      start: 1,
      end: 1,
      unit: /** @type {const} */ ('line'),
    };
    const { deps, id: _taskId, parent, ...payload } = task;
    const declaration = {
      kind: /** @type {const} */ ('declaration'),
      key: {
        namespace: /** @type {import('../../extensions-contract-types.js').FactNamespace} */ (namespace),
        id,
      },
      payload,
      at,
    };
    facts.push(task.type === 'task' && task.labels?.includes('epic')
      ? { ...declaration, entity: 'epic' }
      : { ...declaration, entity: 'task' });
    for (const dep of deps) {
      const dependencySlash = dep.indexOf('/');
      facts.push({
        kind: /** @type {const} */ ('relation'),
        relation: /** @type {const} */ ('depends-on'),
        from: {
          namespace: /** @type {import('../../extensions-contract-types.js').FactNamespace} */ (namespace),
          id,
        },
        to: {
          namespace: /** @type {import('../../extensions-contract-types.js').FactNamespace} */ (dep.slice(0, dependencySlash)),
          id: dep.slice(dependencySlash + 1),
        },
        at,
      });
    }
    if (parent) {
      const parentSlash = parent.indexOf('/');
      facts.push({
        kind: /** @type {const} */ ('relation'),
        relation: /** @type {const} */ ('contains'),
        from: {
          namespace: /** @type {import('../../extensions-contract-types.js').FactNamespace} */ (parent.slice(0, parentSlash)),
          id: parent.slice(parentSlash + 1),
        },
        to: {
          namespace: /** @type {import('../../extensions-contract-types.js').FactNamespace} */ (namespace),
          id,
        },
        at,
      });
    }
  }
  return {
    protocol: 1,
    provider: /** @type {import('../../extensions-contract-types.js').ProviderId} */ (TRACKER_LABEL.split('/')[0]),
    scope: root,
    facts,
    diagnostics,
    coverage: [{
      scope: root,
      claim: 'all current Diarium graph task files were read',
      state: 'complete',
    }],
    metadata: { fileCount: validation.fileCount, kind: 'graph' },
  };
}

/** @satisfies {import('../../extensions.js').SourceExtension} */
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
  readSnapshot: ({ root }) => readSnapshot(root),
  lintSnapshot: ({ root }) => readSnapshot(root, false),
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
