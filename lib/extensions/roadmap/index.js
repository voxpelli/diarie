import { realpath, stat } from 'node:fs/promises';
import {
  basename, dirname, isAbsolute, relative, resolve, sep,
} from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';
import { z } from 'zod';

import { nativeId, providerId } from '../../extensions-contract.js';
import { locationHint } from '../../source-diagnostics.js';
import { InputError } from '../../utils/errors.js';
import { isPresent, readUtf8 } from '../../utils/files.js';
import { describeMarkers } from './markers.js';
import { parseRoadmap } from './parse.js';

/** @import { MarkedItem } from './markers.js' */
/** @import { ExtensionContext, ExtensionPlugin, Fact, HowLimitation, Snapshot, SnapshotDiagnostic } from '../../extensions-contract-types.d.ts' */

const custom = /^\[(?![xX[\]])[\p{L}\p{P}\p{S}]\]$/u;

const markerLabels = z.record(
  z.string().regex(custom, 'Use one symbol or letter in brackets, such as [~]. GFM checkboxes are reserved.'),
  z.union([z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u), z.literal(false)])
);

const settingsSchema = z.object({
  files: z.array(z.string().min(1)).min(1).default(['ROADMAP.md']),
  markerLabels: markerLabels.optional(),
  followLinks: z.boolean().optional(),
}).strict();

/** @typedef {z.infer<typeof settingsSchema>} RoadmapSettings */
/** @typedef {ExtensionContext<RoadmapSettings>} RoadmapContext */

/**
 * @param {RoadmapContext} context
 * @returns {string[]}
 */
function filesOf ({ settings }) {
  return settings?.files ?? ['ROADMAP.md'];
}

/**
 * @param {string} root
 * @param {string} file
 * @returns {boolean}
 */
function inProject (root, file) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

/** @typedef {{canonical:string,root:string}} LinkBase */

/**
 * Only a roadmap link selects a file. Other Markdown links can help
 * explain the selection in how(). A refusal needs a reason so a missing
 * roadmap cannot silently drop out of the result.
 *
 * @param {string} url
 * @param {LinkBase} base
 * @param {'roadmap'|'other-markdown'} [kind]
 * @returns {{target:string,refused?:never}|{refused:string,target?:never,outside?:string}|undefined}
 */
function markdownLink (url, { canonical, root }, kind = 'roadmap') {
  const raw = url.split(/[?#]/, 1)[0] ?? '';
  if (/^(?:[A-Z][A-Z0-9+.-]*:|\/\/)/i.test(raw) || raw.endsWith('/')) return;
  /** @type {string|undefined} */
  let path;
  try {
    path = decodeURIComponent(raw);
  } catch {}
  const name = basename(path ?? raw);
  if (!name.endsWith('.md')) return;
  const type = name === 'ROADMAP.md' ? 'roadmap' : 'other-markdown';
  if (type !== kind) return;
  if (path === undefined) return { refused: 'the link is not valid percent-encoding' };
  if (path.includes('\\') || path.includes('\0')) return { refused: 'the path has characters Diarie does not follow' };
  if (isAbsolute(path)) return { refused: 'the path is absolute, and only relative links are followed' };
  const target = resolve(dirname(canonical), path);
  return inProject(root, target) ? { target: relative(root, target) } : { refused: 'it is outside the project', outside: target };
}

/**
 * @param {string} file
 * @param {string} path
 * @param {unknown} err
 * @returns {string}
 */
function whyUnread (file, path, err) {
  const code = isErrorWithCode(err) ? err.code : undefined;
  if (code === 'ENOENT') return isPresent(path) ? `${file} is a link to something that does not exist` : `There is no file ${file}`;
  if (code === 'EISDIR') return `${file} is a directory. Name the Markdown files in it instead`;
  return `Cannot read ${file}: ${String(err)}`;
}

/** @typedef {{file:string,line:number,url:string,reason:string}} SkippedLink */

/**
 * @param {RoadmapContext} context
 * @param {SkippedLink[]} omissions Filled with the roadmap links that were not followed.
 * @param {boolean} [inspectCoverage]
 * @returns {AsyncGenerator<{file:string,base:LinkBase} & ReturnType<typeof parseRoadmap>, void>}
 */
async function * readRoadmaps (context, omissions, inspectCoverage = false) {
  const { root, signal } = context;
  /** @type {Array<SkippedLink & {outside?:string|undefined}>} */
  const skipped = [];
  signal?.throwIfAborted();
  /** @type {Set<string>} */
  const visitedFiles = new Set();
  const canonicalRoot = await realpath(root).catch(() => {});
  /** @type {Array<{ file: string, link?: Omit<SkippedLink, 'reason'> }>} */
  const pending = filesOf(context).map(file => ({ file })).toReversed();
  const named = new Set(pending.map(({ file }) => resolve(root, file)));
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    signal?.throwIfAborted();
    const { file, link } = entry;
    const path = resolve(root, file);
    /** @type {string} */
    let markdown;
    /** @type {string} */
    let canonical;
    try {
      canonical = await realpath(path);
      signal?.throwIfAborted();
      // A discovered ROADMAP.md belongs to the project, just like its links.
      // Configured files were checked in parseSettings. Only a caller can
      // name an external file directly.
      if (!canonicalRoot || !inProject(canonicalRoot, canonical)) {
        if (link) {
          skipped.push({ ...link, reason: 'it is outside the project', outside: canonical });
          continue;
        }
        if (!context.settings) {
          throw new InputError(`The default ${file} is outside the project. Name the file explicitly to read it`, undefined, 'EREAD');
        }
      }
      if (visitedFiles.has(canonical)) continue;
      markdown = await readUtf8(canonical, signal);
      visitedFiles.add(canonical);
    } catch (err) {
      signal?.throwIfAborted();
      if (err instanceof InputError) throw err;
      const missing = isErrorWithCode(err) && err.code === 'ENOENT';
      // The selected file IS the source, so without it there is no answer. A linked one is a part
      // of the answer, and losing it must not take the readable parts along.
      if (!link) throw new InputError(whyUnread(file, path, err), undefined, missing ? 'ENOSOURCE' : 'EREAD');
      skipped.push({ ...link, reason: missing ? 'the file does not exist' : `it cannot be read (${isErrorWithCode(err) ? err.code : String(err)})` });
      continue;
    }
    signal?.throwIfAborted();
    const parsed = parseRoadmap(file, markdown, inspectCoverage, context.settings?.markerLabels);
    // Keep the first authored path for citations. Resolve every relative reference
    // from the same real file we deduplicate, even if the project root is a symlink.
    const base = { canonical, root: canonicalRoot ?? root };
    yield { file, base, ...parsed };
    // Keep the links as authored context even when they do not extend the read.
    if (context.settings?.followLinks === false) continue;
    /** @type {typeof pending} */
    const next = [];
    /** @type {Set<string>} */
    const seen = new Set();
    for (const { line, url } of parsed.links) {
      const linked = markdownLink(url, base);
      const key = linked?.target ?? url;
      if (!linked || seen.has(key)) continue;
      seen.add(key);
      if (linked.target === undefined) skipped.push({ file, line, url, reason: linked.refused, outside: linked.outside });
      else next.push({ file: linked.target, link: { file, line, url } });
    }
    pending.push(...next.toReversed());
  }
  // An outside link never selects a file. Its target may still have been
  // read explicitly, even after the link. Compare known paths only.
  for (const { outside, ...problem } of skipped) {
    if (outside && (named.has(outside) || visitedFiles.has(outside))) continue;
    omissions.push(problem);
  }
}

/**
 * @param {RoadmapContext} context
 * @returns {Promise<Snapshot>}
 */
async function readSnapshot (context) {
  /** @type {Fact[]} */
  const facts = [];
  /** @type {SnapshotDiagnostic[]} */
  const diagnostics = [];
  /** @type {SkippedLink[]} */
  const skipped = [];
  /** @type {string[]} */
  const markers = [];
  /** @type {MarkedItem[]} */
  const markedItems = [];
  let fileCount = 0;
  for await (const parsed of readRoadmaps(context, skipped)) {
    fileCount++;
    for (const item of parsed.markedItems) markedItems.push(item);
    for (const marker of parsed.markers) markers.push(marker);
    for (const item of parsed.items) {
      const { at, ...payload } = item;
      facts.push({
        kind: /** @type {const} */ ('observation'),
        role: /** @type {const} */ ('checklist'),
        // Changes whenever a line is added above. Only authored IDs could last, and there are none.
        nativeId: nativeId(`${at.file}:${at.start}`),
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
      const target = markdownLink(url, parsed.base)?.target;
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
  const scope = filesOf(context).join(', ');
  const claim = context.settings?.followLinks === false
    ? 'Markdown checkboxes from the selected files only'
    : `Markdown checkboxes from ${fileCount} visited roadmap file(s) and in-project linked roadmaps`;
  const summary = describeMarkers(markers);
  const selection = {
    scope,
    claim,
    ...(summary && { note: `${summary} ${locationHint}` }),
  };
  return {
    protocol: 1,
    provider: providerId('markdown'),
    scope,
    facts,
    diagnostics,
    coverage: [skipped.length
      ? {
          ...selection,
          state: 'partial',
          reason: `linked roadmaps were not read: ${skipped.map(({ file, line, url }) => `${url} (${file}:${line})`).join(', ')}`,
        }
      : { ...selection, state: 'complete' }],
    metadata: { fileCount, kind: 'checklist', ...(markedItems.length && { markedItems }) },
  };
}

/** @satisfies {ExtensionPlugin<RoadmapSettings>} */
const roadmap = {
  name: 'roadmap',
  displayName: 'Markdown roadmap',
  description: 'Checklists in Markdown roadmaps.',
  url: 'https://github.com/voxpelli/diarie/tree/main/lib/extensions/roadmap#readme',
  async parseSettings (value, { root, signal }) {
    signal.throwIfAborted();
    const settings = settingsSchema.parse(value);
    const canonicalRoot = await realpath(root);
    for (const file of settings.files) {
      signal.throwIfAborted();
      const path = resolve(root, file);
      // The config comes with the project, so it may not point at the reader's other files.
      const canonical = await realpath(path).catch(() => {});
      signal.throwIfAborted();
      if (!inProject(root, path) || (canonical && !inProject(canonicalRoot, canonical))) {
        throw new InputError(`The roadmap file ${file} is outside the project. Name it on the command line to read it`, undefined, 'ECONFIG');
      }
    }
    return settings;
  },
  readSnapshot,
  lintSnapshot: readSnapshot,
  async how (context) {
    /** @type {string[]} */
    const files = [];
    /** @type {HowLimitation[]} */
    const limitations = [];
    /** @type {HowLimitation[]} */
    const details = [];
    /** @type {SkippedLink[]} */
    const skipped = [];
    /** @type {Set<string>} */
    const accountedFor = new Set();
    /** @type {Map<string, {file:string,line:number,column?:boolean}>} */
    const references = new Map();
    const followLinks = context.settings?.followLinks !== false;
    /** @type {string[]} */
    const marks = [];
    let annotated = false;
    let struck = false;
    for await (const { base, columns, file, gaps, items, markers, mentions } of readRoadmaps(context, skipped, true)) {
      for (const marker of markers) marks.push(marker);
      annotated ||= items.some(item => item.annotation);
      struck ||= items.some(item => item.hasStrikethrough);
      files.push(file);
      accountedFor.add(base.canonical);
      for (const mention of followLinks ? mentions : []) {
        const target = markdownLink(mention.path, base)?.target;
        if (target && !references.has(target)) references.set(target, { file, line: mention.line });
      }
      for (const column of followLinks ? columns : []) {
        if (!column.some(link => markdownLink(link.path, base)?.target)) continue;
        for (const link of column) {
          const target = markdownLink(link.path, base, 'other-markdown')?.target;
          if (target && !references.has(target)) references.set(target, { file, line: link.line, column: true });
        }
      }
      /** @type {Map<string,{file:string,line:number}[]>} */
      const byDescription = new Map();
      for (const { description, line, navigationLinks } of gaps) {
        if (navigationLinks?.length && navigationLinks.every(url => markdownLink(url, base))) continue;
        const locations = byDescription.get(description) ?? [];
        if (locations.at(-1)?.line !== line) locations.push({ file, line });
        byDescription.set(description, locations);
      }
      for (const [description, locations] of byDescription) {
        details.push({
          description,
          locations: locations.slice(0, 3),
          ...(locations.length > 3 && { additionalLocations: locations.length - 3 }),
        });
      }
    }
    // A mention does not select another file. Only flag existing
    // local paths after all links have been followed, including aliases.
    const root = references.size && await realpath(context.root).catch(() => {});
    for (const [target, { column, ...location }] of references) {
      context.signal?.throwIfAborted();
      const resolved = await realpath(resolve(context.root, target)).catch(() => {});
      if (!root || !resolved || !inProject(root, resolved) || accountedFor.has(resolved)) continue;
      const info = await stat(resolved).catch(() => {});
      if (info?.isFile()) {
        accountedFor.add(resolved);
        const description = column
          ? `a file listed alongside roadmaps, ${target}. Name it explicitly to include it.`
          : `roadmap mentioned in code but not linked or selected: ${target}`;
        limitations.push({ description, locations: [location] });
      }
    }
    for (const { file, line, reason, url } of skipped) {
      details.push({ effect: 'omitted', description: `linked roadmap ${url}, not read because ${reason}`, locations: [{ file, line }] });
    }
    const summary = describeMarkers(marks);
    return {
      covers: [
        followLinks
          ? 'Reads Markdown checkboxes. Follows relative links to ROADMAP.md inside this project. Name other files explicitly.'
          : 'Reads checkboxes in the selected files only. With followLinks disabled, links do not add more files.',
        'Use stats --sections for counts by file and heading path, with links to the first open items.',
        'Unchecked boxes are open candidates. A checked box records only that item.',
        ...(summary ? [`${summary} Check the local legend.`] : []),
        ...(struck ? ['Some boxes contain strikethrough. Check the source to see what changed. The checkbox still determines the count.'] : []),
        ...(annotated ? ['Some boxes are in quotes or footnotes. Check the original before treating those results as current.'] : []),
      ],
      files,
      limitations: [...limitations, ...details],
    };
  },
};

export default roadmap;
