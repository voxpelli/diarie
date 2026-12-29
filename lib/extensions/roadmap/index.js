import { readFile, realpath } from 'node:fs/promises';
import {
  basename, dirname, isAbsolute, relative, resolve, sep,
} from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { nativeId, providerId } from '../../extensions-contract.js';
import { InputError } from '../../utils/errors.js';
import { parseRoadmap } from './parse.js';

/** @import { Fact, HowLimitation, Snapshot, SnapshotDiagnostic, SourceContext, SourcePlugin } from '../../extensions-contract-types.d.ts' */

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
 * Resolve a link that is meant for another roadmap. Anything else is ordinary prose and returns
 * nothing. A roadmap link Diarie will not follow returns the reason, because skipping it silently
 * would let the result claim a coverage it does not have.
 *
 * @param {string} url
 * @param {string} from
 * @param {string} root
 * @returns {{target:string,refused?:never}|{refused:string,target?:never}|undefined}
 */
function linkedRoadmap (url, from, root) {
  const raw = url.split(/[?#]/, 1)[0] ?? '';
  if (/^(?:[A-Z][A-Z0-9+.-]*:|\/\/)/i.test(raw) || raw.endsWith('/')) return;
  /** @type {string|undefined} */
  let path;
  try {
    path = decodeURIComponent(raw);
  } catch {}
  if (basename(path ?? raw) !== 'ROADMAP.md') return;
  if (path === undefined) return { refused: 'the link is not valid percent-encoding' };
  if (path.includes('\\') || path.includes('\0')) return { refused: 'the path has characters Diarie does not follow' };
  if (isAbsolute(path)) return { refused: 'the path is absolute, and only relative links are followed' };
  const target = resolve(dirname(from), path);
  return inProject(root, target) ? { target: relative(root, target) } : { refused: 'it is outside the project' };
}

/** @typedef {{file:string,line:number,url:string,reason:string}} SkippedLink */

/**
 * @param {SourceContext} context
 * @param {SkippedLink[]} skipped Filled with the roadmap links that were not followed.
 * @param {boolean} [inspectCoverage]
 * @returns {AsyncGenerator<{file:string} & ReturnType<typeof parseRoadmap>, void>}
 */
async function * readRoadmaps ({ root, source, visitedFiles = new Set() }, skipped, inspectCoverage = false) {
  const canonicalRoot = await realpath(root).catch(() => {});
  /** @type {Array<{ file: string, link?: Omit<SkippedLink, 'reason'> }>} */
  const pending = [{ file: source }];
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const { file, link } = entry;
    const path = resolve(root, file);
    /** @type {string} */
    let markdown;
    try {
      const canonical = await realpath(path);
      if (link && (!canonicalRoot || !inProject(canonicalRoot, canonical))) {
        skipped.push({ ...link, reason: 'it is outside the project' });
        continue;
      }
      if (visitedFiles.has(canonical)) continue;
      markdown = await readFile(canonical, 'utf8');
      visitedFiles.add(canonical);
    } catch (err) {
      const missing = isErrorWithCode(err) && err.code === 'ENOENT';
      // The selected file IS the source, so without it there is no answer. A linked one is a part
      // of the answer, and losing it must not take the readable parts along.
      if (!link) throw new InputError(`Cannot read ${file}: ${String(err)}`, undefined, missing ? 'ENOSOURCE' : 'EREAD');
      skipped.push({ ...link, reason: missing ? 'the file does not exist' : `it cannot be read (${isErrorWithCode(err) ? err.code : String(err)})` });
      continue;
    }
    const parsed = parseRoadmap(file, markdown, inspectCoverage);
    yield { file, ...parsed };
    /** @type {typeof pending} */
    const next = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const { line, url } of parsed.links) {
      const linked = linkedRoadmap(url, path, root);
      const key = linked?.target ?? url;
      if (!linked || seen.has(key)) continue;
      seen.add(key);
      if (linked.target === undefined) skipped.push({ file, line, url, reason: linked.refused });
      else next.push({ file: linked.target, link: { file, line, url } });
    }
    pending.push(...next.toReversed());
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
  /** @type {SkippedLink[]} */
  const skipped = [];
  let fileCount = 0;
  for await (const parsed of readRoadmaps(context, skipped)) {
    fileCount++;
    const path = resolve(context.root, parsed.file);
    for (const item of parsed.items) {
      const { source, ...payload } = item;
      const at = { file: source.file, start: source.line, end: source.line, unit: /** @type {const} */ ('line') };
      facts.push({
        kind: /** @type {const} */ ('observation'),
        role: /** @type {const} */ ('checklist'),
        // Changes whenever a line is added above. Only authored IDs could last, and there are none.
        nativeId: nativeId(`${source.file}:${source.line}`),
        payload,
        at,
      });
      if (!item.title) {
        diagnostics.push({ severity: /** @type {const} */ ('error'), code: 'MARKDOWN_EMPTY_CHECKBOX', message: 'empty checkbox', at });
      }
    }
    /** @type {Set<string>} */
    const targets = new Set();
    for (const { line, url } of parsed.links) {
      const target = linkedRoadmap(url, path, context.root)?.target;
      if (target === undefined || targets.has(target)) continue;
      targets.add(target);
      facts.push({
        kind: /** @type {const} */ ('relation'),
        relation: /** @type {const} */ ('links-to'),
        fromScope: parsed.file,
        toScope: target,
        at: { file: parsed.file, start: line, end: line, unit: /** @type {const} */ ('line') },
      });
    }
  }
  for (const { file, line, reason, url } of skipped) {
    diagnostics.push({
      severity: /** @type {const} */ ('warning'),
      code: 'MARKDOWN_LINK_SKIPPED',
      effect: /** @type {const} */ ('omitted'),
      message: `linked roadmap ${url} was not read because ${reason}. Its items are MISSING from this result`,
      at: { file, start: line, end: line, unit: /** @type {const} */ ('line') },
    });
  }
  const claim = `Markdown checkboxes from ${fileCount} visited roadmap file(s) and in-project linked roadmaps`;
  return {
    protocol: 1,
    provider: providerId('markdown'),
    scope: context.source,
    facts,
    diagnostics,
    coverage: [skipped.length
      ? {
          scope: context.source,
          claim,
          state: 'partial',
          reason: `linked roadmaps were not read: ${skipped.map(({ file, line, url }) => `${url} (${file}:${line})`).join(', ')}`,
        }
      : { scope: context.source, claim, state: 'complete' }],
    metadata: { fileCount, kind: 'checklist' },
  };
}

/** @satisfies {SourcePlugin} */
const roadmap = {
  name: 'roadmap',
  displayName: 'Markdown roadmap',
  description: 'Checklists in Markdown roadmaps.',
  url: 'https://github.com/voxpelli/diarie/tree/main/lib/extensions/roadmap#readme',
  readSnapshot,
  lintSnapshot: readSnapshot,
  async how (context) {
    /** @type {string[]} */
    const files = [];
    /** @type {HowLimitation[]} */
    const limitations = [];
    /** @type {SkippedLink[]} */
    const skipped = [];
    for await (const { file, gaps } of readRoadmaps(context, skipped, true)) {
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
    for (const { file, line, reason, url } of skipped) {
      limitations.push({ description: `linked roadmap ${url}, not read because ${reason}`, locations: [{ file, line }] });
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
