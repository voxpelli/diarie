import { join, relative, resolve } from 'node:path';

import { factNamespace, providerId } from '../../extensions-contract.js';
import { TASKS_DIR, TRACKER_LABEL } from './schema.js';
import { NoStoreError } from './store/errors.js';
import { loadedTaskToTask, loadTasksWithWarnings } from './store/load-tasks.js';
import { validateStore } from './validate.js';
import {
  assertNotPluginsOwnStore, hasStore, legacyTrackerDirIn, rootFromEnv, trackerDirIn,
} from './store/root.js';

/** @import { Fact, Snapshot, SourcePlugin } from '../../extensions-contract-types.d.ts' */

/**
 * @param {string} root
 * @param {boolean} [includeLoaderWarnings]
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot (root, includeLoaderWarnings = true) {
  const { skipped, tasks, warnings } = await loadTasksWithWarnings(root);
  const validation = await validateStore(root);
  /** @type {Fact[]} */
  const facts = [];
  const diagnostics = [
    ...(includeLoaderWarnings
      ? warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_NORMALIZED', effect: /** @type {const} */ ('changed'), message }))
      : []),
    ...validation.errors.map(message => ({ severity: /** @type {const} */ ('error'), code: 'DIARIUM_INVALID', message })),
    ...validation.warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_WARNING', message })),
    ...validation.notices.map(message => ({ severity: /** @type {const} */ ('notice'), code: 'DIARIUM_NOTICE', message })),
  ];
  const base = resolve(root);
  const tasksDir = relative(base, join(trackerDirIn(base)?.path ?? base, TASKS_DIR));
  for (const loaded of tasks) {
    const task = loadedTaskToTask(loaded);
    const slash = task.id.indexOf('/');
    const namespace = task.id.slice(0, slash);
    const id = task.id.slice(slash + 1);
    // The YAML parser gives no supported way to learn the row's line, so only the file is known.
    const at = { file: join(tasksDir, loaded._file ?? `tasks-${loaded._slug}.yml`) };
    const { deps, id: _taskId, parent, ...payload } = task;
    const declaration = {
      kind: /** @type {const} */ ('declaration'),
      key: {
        namespace: factNamespace(namespace),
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
          namespace: factNamespace(namespace),
          id,
        },
        to: {
          namespace: factNamespace(dep.slice(0, dependencySlash)),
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
          namespace: factNamespace(parent.slice(0, parentSlash)),
          id: parent.slice(parentSlash + 1),
        },
        to: {
          namespace: factNamespace(namespace),
          id,
        },
        at,
      });
    }
  }
  return {
    protocol: 1,
    provider: providerId(TRACKER_LABEL.slice(0, TRACKER_LABEL.indexOf('/'))),
    scope: root,
    facts,
    diagnostics,
    coverage: [{
      scope: root,
      claim: 'all current Diarium graph task files were read',
      ...(skipped.length
        ? { state: /** @type {const} */ ('partial'), reason: `rows are missing from ${skipped.join(', ')}` }
        : { state: /** @type {const} */ ('complete') }),
    }],
    metadata: { fileCount: validation.fileCount, kind: 'graph', validatesGraph: true },
  };
}

/** @satisfies {SourcePlugin} */
const diarium = {
  // The name it is selected by, not a directory.
  // ast-grep-ignore: no-hardcoded-tracker-dir
  name: 'diarium',
  displayName: 'Diarium',
  description: 'The task graph in YAML files, with states and dependencies.',
  // An address, not a directory.
  // ast-grep-ignore: no-hardcoded-tracker-dir
  url: 'https://github.com/voxpelli/diarie/tree/main/lib/extensions/diarium#readme',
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
  how ({ root }) {
    // The text below is fixed, so without this it would describe a store that is not there.
    if (!hasStore(root)) throw new NoStoreError(root, false);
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
