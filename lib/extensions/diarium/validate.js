import { readFile } from 'node:fs/promises';

import { lintRecords, lintTasks } from '../../validate.js';
import { RECORD_DIRS, TASKS_DIR } from './schema.js';
import { parseFrontmatter } from './store/frontmatter.js';
import { listStoreEntries } from './store/list-store-entries.js';
import { ignoredTaskFilesMessage } from './store/list-task-files.js';

/** @import { StoreRecord } from './store/list-store-entries.js' */
/** @import { TaskFile, TaskFiles } from './store/load-tasks.js' */
/** @import { LintResult } from '../../extensions-contract-types.d.ts' */

const EXPECTED = [TASKS_DIR, ...Object.values(RECORD_DIRS)].map(dir => `${dir}/`).join(', ');

/**
 * @param {string} root
 * @param {TaskFiles} source
 * @param {AbortSignal} [signal]
 * @returns {Promise<LintResult>}
 */
export async function validateStore (root, { files: sourceFiles, ignored }, signal) {
  const { records, unrecognized } = await listStoreEntries(root);
  signal?.throwIfAborted();
  const result = await validateFiles(sourceFiles, records, signal);
  return {
    ...result,
    warnings: [
      ...(ignored.length ? [ignoredTaskFilesMessage(ignored)] : []),
      ...result.warnings,
      ...unrecognized.map(entry => strayMessage(entry)),
    ],
  };
}

/**
 * Check the same graph for a normal read and a proposed import. A record
 * can be on disk or supplied as the exact text the import would write.
 *
 * @param {TaskFile[]} sourceFiles
 * @param {Array<StoreRecord | (Omit<StoreRecord, 'path'> & { content: string })>} records
 * @param {AbortSignal} [signal]
 * @returns {Promise<LintResult>}
 */
export async function validateFiles (sourceFiles, records, signal) {
  /** @type {Array<{ name: string, tasks: unknown }>} */
  const files = [];
  /** @type {string[]} */
  const parseErrors = [];
  for (const entry of sourceFiles) {
    if ('error' in entry) parseErrors.push(`${entry.file}: invalid YAML — ${entry.error}`);
    else files.push(entry);
  }

  /** @type {Array<{ name: string, base: string, type: string, data: Record<string, unknown> }>} */
  const parsedRecords = [];

  for (const record of records) {
    /** @type {string} */
    let content;
    try {
      content = 'content' in record ? record.content : await readFile(record.path, { encoding: 'utf8', signal });
    } catch (err) {
      signal?.throwIfAborted();
      // One bad record must not take the task graph down with it: `ready` reads this report too.
      parseErrors.push(`${record.name}: cannot be read — ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const parsed = parseFrontmatter(content);
    if (parsed.ok) parsedRecords.push({ ...record, data: parsed.data });
    else parseErrors.push(`${record.name}: ${parsed.reason}`);
  }

  const lint = lintTasks(files);
  const recordLint = lintRecords(parsedRecords);

  return {
    errors: [...parseErrors, ...lint.errors, ...recordLint.errors],
    warnings: lint.warnings,
    notices: [],
    fileCount: files.length + parsedRecords.length,
  };
}

/**
 * @param {{ name: string, isDirectory: boolean }} entry
 * @returns {string}
 */
function strayMessage ({ isDirectory, name }) {
  return isDirectory
    ? `${name}/: unrecognized directory in the store — nothing reads inside it, so any records there are MISSING from every count (expected ${EXPECTED}; prefix it with a dot to keep it and be ignored)`
    : `${name}: unrecognized file in the store — nothing reads it (expected ${EXPECTED}; prefix it with a dot to keep it and be ignored)`;
}
