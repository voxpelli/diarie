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

/**
 * @param {import('../../extensions.js').SourceContext} context
 * @param {boolean} [inspectCoverage]
 * @returns {AsyncGenerator<{file:string} & ReturnType<typeof parseRoadmap>, void>}
 */
async function * readRoadmaps ({ root, source, visitedFiles = new Set() }, inspectCoverage = false) {
  const canonicalRoot = await realpath(root).catch(() => {});
  /** @type {Array<{ file: string, linkedFrom?: string }>} */
  const pending = [{ file: source }];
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
    const parsed = parseRoadmap(file, markdown, inspectCoverage);
    yield { file, ...parsed };
    for (const url of parsed.links.toReversed()) {
      const target = linkedRoadmap(url, path, root);
      if (target !== undefined) pending.push({ file: target, linkedFrom: file });
    }
  }
}

/**
 * @param {import('../../extensions.js').SourceContext} context
 * @returns {Promise<Extract<import('../../extensions.js').SourceData, {kind:'checklist'}>>}
 */
async function readChecklist (context) {
  /** @type {import('../../extensions.js').ChecklistItem[]} */
  const items = [];
  let fileCount = 0;
  for await (const parsed of readRoadmaps(context)) {
    fileCount++;
    for (const item of parsed.items) items.push(item);
  }
  const errors = items.filter(item => !item.title).map(({ source }) => `${source.file}:${source.line}: empty checkbox`);
  return {
    kind: 'checklist',
    items,
    warnings: errors,
    validation: { errors, warnings: [], notices: [], fileCount },
  };
}

/** @type {import('../../extensions.js').SourceExtension} */
const roadmap = {
  name: 'roadmap',
  readSource: readChecklist,
  async lintTasks (context) {
    const { validation } = await readChecklist(context);
    return validation;
  },
  async how (context) {
    /** @type {string[]} */
    const files = [];
    /** @type {import('../../extensions.js').HowLimitation[]} */
    const limitations = [];
    for await (const { file, gaps } of readRoadmaps(context, true)) {
      files.push(file);
      /** @type {Map<string,{file:string,line:number}[]>} */
      const byDescription = new Map();
      for (const { description, line, navigationLinks } of gaps) {
        const path = resolve(context.root, file);
        if (navigationLinks?.length && navigationLinks.every(url => linkedRoadmap(url, path, context.root))) continue;
        const locations = byDescription.get(description) ?? [];
        locations.push({ file, line });
        byDescription.set(description, locations);
      }
      for (const [description, locations] of byDescription) {
        limitations.push({
          description,
          locations: locations.slice(0, 3),
          ...(locations.length > 3 && { additionalLocations: locations.length - 3 }),
        });
      }
    }
    return {
      covers: [
        'Reads Markdown checkboxes and links to nested roadmaps.',
        'Groups checklist items by their roadmap file and heading path.',
        'Unchecked boxes are open candidates. Checked boxes are complete.',
      ],
      files,
      limitations,
    };
  },
};

export default roadmap;
