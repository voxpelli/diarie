import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isObject } from '@voxpelli/typed-utils';
import yaml from 'js-yaml';

import { lintRecords, lintTasks } from '../../validate.js';
import { RECORD_DIRS, TASKS_DIR } from './schema.js';
import { parseFrontmatter } from './store/frontmatter.js';
import { listStoreEntries } from './store/list-store-entries.js';
import { ignoredTaskFilesMessage, listTaskFiles } from './store/list-task-files.js';
import { slugOf } from './store/utils.js';

/** @import { LintResult } from '../../extensions-contract-types.d.ts' */

const EXPECTED = [TASKS_DIR, ...Object.values(RECORD_DIRS)].map(dir => `${dir}/`).join(', ');

/**
 * @param {string} root
 * @returns {Promise<LintResult>}
 */
export async function validateStore (root) {
  const { ignored, names, tasksDir } = await listTaskFiles(root);

  /** @type {Array<{ name: string, tasks: unknown }>} */
  const files = [];
  /** @type {string[]} */
  const parseErrors = [];

  for (const name of names) {
    /** @type {unknown} */
    let doc;
    try {
      doc = yaml.load(await readFile(join(tasksDir, name), 'utf8'));
    } catch (err) {
      parseErrors.push(`${name}: invalid YAML — ${(err instanceof Error ? err.message : String(err)).split('\n')[0]}`);
      continue;
    }
    files.push({ name: slugOf(name), tasks: isObject(doc) ? doc['tasks'] : undefined });
  }

  const { records, unrecognized } = await listStoreEntries(root);
  /** @type {Array<{ name: string, base: string, type: string, data: Record<string, unknown> }>} */
  const parsedRecords = [];

  for (const record of records) {
    /** @type {string} */
    let content;
    try {
      content = await readFile(record.path, 'utf8');
    } catch (err) {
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
    warnings: [
      ...(ignored.length ? [ignoredTaskFilesMessage(ignored)] : []),
      ...lint.warnings,
      ...unrecognized.map(entry => strayMessage(entry)),
    ],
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
