import { readFile, realpath } from 'node:fs/promises';
import {
  basename, dirname, isAbsolute, relative, resolve, sep,
} from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { InputError } from '../../utils/errors.js';
import { parseRoadmap } from './parse.js';

/**
 * @param {string} root
 * @param {string} file
 * @returns {boolean}
 */
function inProject (root, file) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

/**
 * @param {string} url
 * @param {string} from
 * @param {string} root
 * @returns {string|undefined}
 */
function linkedRoadmap (url, from, root) {
  let path;
  try {
    path = decodeURIComponent(url.split(/[?#]/, 1)[0] ?? '');
  } catch {
    return;
  }
  if (/^[A-Z][A-Z0-9+.-]*:/i.test(path) || path.includes('\\') || path.includes('\0') ||
      path.endsWith('/') || isAbsolute(path) || basename(path) !== 'ROADMAP.md') return;
  const target = resolve(dirname(from), path);
  return inProject(root, target) ? relative(root, target) : undefined;
}

/** @type {import('../../extensions.js').SourceExtension} */
const roadmap = {
  name: 'roadmap',
  async readSource ({ root, source, visitedFiles = new Set() }) {
    const canonicalRoot = await realpath(root).catch(() => {});
    /** @type {import('../../extensions.js').ChecklistItem[]} */
    const items = [];
    /** @type {Array<{ file: string, linkedFrom?: string }>} */
    const pending = [{ file: source }];
    let fileCount = 0;
    for (let entry = pending.pop(); entry; entry = pending.pop()) {
      const { file, linkedFrom } = entry;
      const path = resolve(root, file);
      let markdown;
      try {
        const canonical = await realpath(path);
        if (linkedFrom !== undefined && (!canonicalRoot || !inProject(canonicalRoot, canonical))) continue;
        if (visitedFiles.has(canonical)) continue;
        markdown = await readFile(canonical, 'utf8');
        visitedFiles.add(canonical);
      } catch (err) {
        const code = isErrorWithCode(err) && err.code === 'ENOENT' ? 'ENOSOURCE' : 'EREAD';
        const origin = linkedFrom === undefined ? '' : ` (linked from ${linkedFrom})`;
        throw new InputError(`Cannot read ${file}${origin}: ${String(err)}`, undefined, code);
      }
      fileCount++;
      const parsed = parseRoadmap(file, markdown);
      for (const item of parsed.items) items.push(item);
      for (const url of parsed.links.toReversed()) {
        const target = linkedRoadmap(url, path, root);
        if (target !== undefined) pending.push({ file: target, linkedFrom: file });
      }
    }
    const errors = items.filter(item => !item.title).map(({ source }) => `${source.file}:${source.line}: empty checkbox`);
    return {
      items,
      tasks: [],
      warnings: errors,
      validation: { errors, warnings: [], notices: [], fileCount },
    };
  },
};

export default roadmap;
