import {
  dirname, join, relative, resolve,
} from 'node:path';

import { factNamespace, providerId } from '../../extensions-contract.js';
import { DIARIUM_NAME } from './schema.js';
import { listStoreEntries } from './store/list-store-entries.js';
import { ignoredTaskFilesMessage, listTaskFiles } from './store/list-task-files.js';
import { loadedTaskToTask, readTaskFiles, tasksWithWarnings } from './store/load-tasks.js';
import { validateStore } from './validate.js';

/** @import { ExtensionContext, ExtensionPlugin, Fact, HowLimitation, Snapshot, SnapshotDiagnostic } from '../../extensions-contract-types.d.ts' */

/**
 * @param {ExtensionContext} context
 * @param {boolean} [includeLoaderWarnings]
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot ({ root, signal }, includeLoaderWarnings = true) {
  const source = await readTaskFiles(root, signal);
  const { files, ignored } = source;
  const validation = await validateStore(root, files, signal);
  const { skipped, tasks, warnings } = tasksWithWarnings(source, { validated: true });
  /** @type {Fact[]} */
  const facts = [];
  const tasksDir = relative(resolve(root), source.tasksDir);
  /** @type {SnapshotDiagnostic[]} */
  const diagnostics = [
    ...(includeLoaderWarnings
      ? warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_NORMALIZED', effect: /** @type {const} */ ('changed'), message }))
      : []),
    ...validation.errors.map(({ at, message }) => ({
      severity: /** @type {const} */ ('error'),
      code: 'DIARIUM_INVALID',
      message,
      ...(at && { at: { ...at, file: join(dirname(tasksDir), at.file) } }),
    })),
    ...validation.warnings.map(message => ({ severity: /** @type {const} */ ('warning'), code: 'DIARIUM_WARNING', message })),
    ...validation.notices.map(message => ({ severity: /** @type {const} */ ('notice'), code: 'DIARIUM_NOTICE', message })),
  ];
  const omissions = ignored.length
    ? [ignoredTaskFilesMessage(ignored), ...validation.omissions]
    : validation.omissions;
  for (const message of omissions) {
    diagnostics.push({
      severity: 'warning',
      code: 'DIARIUM_UNMATCHED',
      effect: 'omitted',
      message,
    });
  }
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
  const matching = `${files.length} matching file${files.length === 1 ? '' : 's'}`;
  const omitted = ignored.length + validation.omissions.length;
  const other = omitted ? `, ${omitted} other ${omitted === 1 ? 'entry' : 'entries'} skipped` : '';
  return {
    protocol: 1,
    provider: providerId(DIARIUM_NAME),
    scope: root,
    facts,
    diagnostics,
    coverage: [{
      scope: root,
      claim: `Diarium graph rows in ${tasksDir} (tasks-*.yml or tasks-*.yaml, ${matching}${other})`,
      ...(skipped.length
        ? { state: /** @type {const} */ ('partial'), reason: `rows are missing from ${skipped.join(', ')}` }
        : { state: /** @type {const} */ ('complete') }),
    }],
    metadata: { fileCount: validation.fileCount, kind: 'graph', validatesGraph: true },
  };
}

/** @satisfies {ExtensionPlugin} */
const diarium = {
  name: DIARIUM_NAME,
  displayName: 'Diarium',
  description: 'The task graph in YAML files, with states and dependencies.',
  // An address, not a directory.
  // ast-grep-ignore: no-hardcoded-tracker-dir
  url: 'https://github.com/voxpelli/diarie/tree/main/lib/extensions/diarium#readme',
  readSnapshot,
  lintSnapshot: context => readSnapshot(context, false),
  async how ({ root, signal }) {
    const { ignored, names, tasksDir } = await listTaskFiles(root);
    signal?.throwIfAborted();
    const { records, unrecognized } = await listStoreEntries(root);
    signal?.throwIfAborted();
    const dir = relative(root, tasksDir);
    const store = dirname(dir);
    /** @type {HowLimitation[]} */
    const limitations = [];
    for (const type of ['decision', 'doc']) {
      const files = records
        .filter(record => record.type === type)
        .map(record => relative(root, record.path))
        .toSorted();
      if (!files.length) continue;
      limitations.push({
        description: type === 'decision'
          ? 'decision history. Validation checks frontmatter but cannot tell which decisions still apply.'
          : 'document contents. Validation checks frontmatter and leaves the body to the reader.',
        locations: files.slice(0, 3).map(file => ({ file, line: 1 })),
        ...(files.length > 3 && { additionalLocations: files.length - 3 }),
      });
    }
    const skipped = [
      ...ignored.map(file => join(dir, file)),
      ...unrecognized.map(entry => join(store, entry.name)),
    ];
    if (skipped.length) {
      const examples = skipped.toSorted().slice(0, 3).join(', ');
      const more = skipped.length > 3 ? ` and ${skipped.length - 3} more` : '';
      limitations.push({ effect: 'omitted', description: `Unrecognised entries are skipped: ${examples}${more}` });
    }

    return {
      covers: [
        `Reads the explicit task graph in ${store}/`,
        'Uses task status, dependencies, and parent relationships to determine readiness.',
        'Run validate to catch unknown task fields. A misspelled dependency field can make a task look ready.',
      ],
      files: names.map(file => join(dir, file)).toSorted(),
      limitations,
    };
  },
};

export default diarium;
