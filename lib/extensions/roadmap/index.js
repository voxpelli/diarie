import { readFile, realpath } from 'node:fs/promises';
import {
  basename, dirname, isAbsolute, relative, resolve, sep,
} from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { nativeId, providerId } from '../../extensions-contract.js';
import { InputError } from '../../utils/errors.js';
import { parseRoadmap } from './parse.js';

/** @import { Fact, Snapshot, SnapshotDiagnostic } from '../../extensions-contract-types.d.ts' */
/** @import { HowLimitation, SourceContext, SourceExtension } from '../../extensions.js' */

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
  /** @type {string} */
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
 * @param {SourceContext} context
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
    /** @type {string} */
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
 * @param {SourceContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot (context) {
  /** @type {Fact[]} */
  const facts = [];
  /** @type {SnapshotDiagnostic[]} */
  const diagnostics = [];
  let fileCount = 0;
  for await (const parsed of readRoadmaps(context)) {
    fileCount++;
    const path = resolve(context.root, parsed.file);
    for (const item of parsed.items) {
      const { source, ...payload } = item;
      facts.push({
        kind: /** @type {const} */ ('observation'),
        role: /** @type {const} */ ('checklist'),
        nativeId: nativeId(`${source.file}:${source.line}`),
        payload,
        at: { file: source.file, start: source.line, end: source.line, unit: /** @type {const} */ ('line') },
      });
    }
    for (const url of parsed.links) {
      const target = linkedRoadmap(url, path, context.root);
      if (target !== undefined) {
        facts.push({
          kind: /** @type {const} */ ('relation'),
          relation: /** @type {const} */ ('links-to'),
          fromScope: parsed.file,
          toScope: target,
          at: { file: parsed.file, start: 1, end: 1, unit: /** @type {const} */ ('line') },
        });
      }
    }
    for (const item of parsed.items.filter(item => !item.title)) {
      diagnostics.push({
        severity: /** @type {const} */ ('error'),
        code: 'MARKDOWN_EMPTY_CHECKBOX',
        message: `${item.source.file}:${item.source.line}: empty checkbox`,
        at: { file: item.source.file, start: item.source.line, end: item.source.line, unit: /** @type {const} */ ('line') },
      });
    }
  }
  return {
    protocol: 1,
    provider: providerId('markdown'),
    scope: context.source,
    facts,
    diagnostics,
    coverage: [{
      scope: context.source,
      claim: `Markdown checkboxes from ${fileCount} visited roadmap file(s) and in-project linked roadmaps`,
      state: 'complete',
    }],
    metadata: { fileCount, kind: 'checklist' },
  };
}

/** @satisfies {SourceExtension} */
const roadmap = {
  name: 'roadmap',
  readSnapshot,
  lintSnapshot: readSnapshot,
  async how (context) {
    /** @type {string[]} */
    const files = [];
    /** @type {HowLimitation[]} */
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
