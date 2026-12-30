import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { lintRecords, lintTasks } from '../../validate.js';
import { RECORD_DIRS, TASKS_DIR } from './schema.js';
import { parseFrontmatter } from './store/frontmatter.js';
import { listStoreEntries } from './store/list-store-entries.js';
import { ignoredTaskFilesMessage } from './store/list-task-files.js';

/** @import { StoreRecord } from './store/list-store-entries.js' */
/** @import { TaskFile, TaskFiles } from './store/load-tasks.js' */
/** @import { LintResult, SourceExcerpt } from '../../extensions-contract-types.d.ts' */
/** @typedef {{message:string,at?:SourceExcerpt}} StoreError */
/** @typedef {Pick<LintResult,'warnings'|'fileCount'|'notices'> & {errors:StoreError[]}} StoreReport */

const EXPECTED = [TASKS_DIR, ...Object.values(RECORD_DIRS)].map(dir => `${dir}/`).join(', ');

/**
 * @param {string} root
 * @param {TaskFiles} source
 * @param {AbortSignal} [signal]
 * @returns {Promise<StoreReport>}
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
 * @returns {Promise<StoreReport>}
 */
export async function validateFiles (sourceFiles, records, signal) {
  /** @type {Array<{ name: string, tasks: unknown }>} */
  const files = [];
  /** @type {StoreError[]} */
  const parseErrors = [];
  for (const entry of sourceFiles) {
    if ('error' in entry) {
      const message = `invalid YAML — ${entry.error}`;
      parseErrors.push(entry.point
        ? { message, at: { file: join(TASKS_DIR, entry.file), ...entry.point } }
        : { message: `${entry.file}: ${message}` });
    } else files.push(entry);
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
      parseErrors.push({ message: `${record.name}: cannot be read — ${err instanceof Error ? err.message : String(err)}` });
      continue;
    }
    const parsed = parseFrontmatter(content);
    if (parsed.ok) parsedRecords.push({ ...record, data: parsed.data });
    else {
      parseErrors.push(parsed.point
        ? { message: parsed.reason, at: { file: record.name, ...parsed.point } }
        : { message: `${record.name}: ${parsed.reason}` });
    }
  }

  const lint = lintTasks(files);
  const recordLint = lintRecords(parsedRecords);

  const errors = [...lint.errors, ...recordLint.errors].map(message => ({ message }));
  return {
    errors: [...parseErrors, ...errors],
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
