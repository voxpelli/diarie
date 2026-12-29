import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { resolvePluginsInOrder } from 'plugin-importer';
import { findCauseByReference } from 'pony-cause';
import {
  isErrorWithCode, isKeyWithType, isObject, isStringArray,
} from '@voxpelli/typed-utils';

import { assertSnapshot } from './extensions-contract.js';
import { InputError } from './utils/errors.js';

/** @import { Coverage, Snapshot, SnapshotDiagnostic } from './extensions-contract-types.d.ts' */
/** @import { GlobalId, Priority, Status, TaskType } from './schema.js' */

/** Published separately, so an ordinary install carries no MCP client. */
const liggarePath = 'diarie-liggare';

const builtIns = new Map([
  ['hello-world', './extensions/hello-world/index.js'],
  ['liggare', liggarePath],
]);

const namedSources = new Map([
  ['liggare', liggarePath],
  ['diarium', './extensions/diarium/index.js'],
]);

/**
 * @param {string} source
 * @returns {boolean}
 */
export function isNamedSource (source) {
  return namedSources.has(source);
}

/**
 * @param {string} root
 * @returns {Promise<string[]>}
 */
async function configuredNames (root) {
  const path = resolve(root, 'diarie.config.json');
  /** @type {unknown} */
  let config;
  try {
    config = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (isErrorWithCode(err) && err.code === 'ENOENT') return [];
    throw new InputError(`Cannot read ${path}: ${String(err)}`, undefined, 'ECONFIG');
  }
  if (!isObject(config) || !isStringArray(config['extensions']) || Object.keys(config).length !== 1) {
    throw new InputError(`Expected only an extensions array of names in ${path}`, undefined, 'ECONFIG');
  }
  return config['extensions'];
}

/**
 * @typedef Reminder
 * @property {number} id
 * @property {string} title
 * @property {string} term
 * @property {string|null} condition
 * @property {{file: string, line: number}} source
 * @typedef ChecklistItem
 * @property {string} title
 * @property {boolean} checked
 * @property {string[]} headings
 * @property {{file:string,line?:number}} source Without a line when the source gave only an offset.
 * @property {string[]} links
 * @property {string[]} issueRefs
 * @property {string} [about]
 * @property {Reminder} [reminder]
 * @typedef Task
 * @property {GlobalId} id
 * @property {string} [title]
 * @property {Status} [status]
 * @property {Priority} [priority]
 * @property {TaskType} [type]
 * @property {GlobalId[]} deps
 * @property {GlobalId} [parent]
 * @property {string[]} [labels]
 * @property {string[]} [acceptance_criteria]
 * @property {string} [agent]
 * @property {string} [updated]
 * @property {string} [description]
 * @typedef SourceContext
 * @property {string} root
 * @property {string} source
 * @property {Set<string>} [visitedFiles] Canonical paths already read in this project load.
 * @property {string|undefined} [version]
 * @property {'flag'|'environment'|'discovered'} [rootOrigin]
 * @typedef LintResult
 * @property {string[]} errors
 * @property {string[]} warnings
 * @property {string[]} notices
 * @property {number} fileCount
 * @property {string[]} [incomplete]
 * @typedef HowLimitation
 * @property {string} description
 * @property {Array<{file:string,line:number}>} [locations]
 * @property {number} [additionalLocations]
 * @typedef HowDescription
 * @property {string[]} covers
 * @property {HowLimitation[]} limitations
 * @property {string[]} [files]
 * @typedef HowEntry
 * @property {string} name
 * @property {string} [source]
 * @property {HowDescription|undefined} [guidance]
 * @typedef SourceExtension
 * @property {string} name
 * @property {(context:SourceContext) => boolean|Promise<boolean>} [detect]
 * @property {(context:SourceContext) => Promise<Snapshot>} readSnapshot
 * @property {(context:SourceContext) => Promise<Snapshot>} [lintSnapshot]
 * @property {(context:Pick<SourceContext, 'root'>) => string|undefined} [rootHint]
 * @property {(context:SourceContext) => HowDescription|Promise<HowDescription>} [how]
 * @typedef ExtensionOutput
 * @property {Reminder[]} [due] Due reminders with source locations.
 * @property {Coverage[]} [coverage] What the output covers. Anything but complete is reported.
 * @property {string[]} [messages] Plain text to show alongside the readiness result.
 * @typedef Context
 * @property {string} root
 * @property {string|undefined} [version]
 * @property {readonly ChecklistItem[]} items
 * @property {readonly string[]} [sources]
 * @property {readonly Task[]} tasks
 * @typedef Extension
 * @property {string} name
 * @property {string[]} [dependencies]
 * @property {(context:Context) => Promise<ExtensionOutput>} contribute
 * @property {(context:{root:string}) => HowDescription|Promise<HowDescription>} [how]
 * @property {(context:{root:string,sources:readonly string[]}) => LintResult|Promise<LintResult>} [lintTasks]
 * @typedef {(ExtensionOutput & {name:string,error?:never}) | {name:string,code:string,error:string,due?:never,messages?:never,coverage?:never}} Contribution
 */

/**
 * @param {unknown} module
 * @returns {Extension|SourceExtension}
 */
function validateLoadedModule (module) {
  const definition = isObject(module) ? module['default'] : undefined;
  if (!isLoadedExtension(definition)) {
    throw new TypeError('Expected a default extension with a name and a contribute or readSnapshot method');
  }
  return definition;
}

/**
 * @param {unknown} value
 * @returns {value is Extension|SourceExtension}
 */
function isLoadedExtension (value) {
  return isKeyWithType(value, 'name', 'string') &&
    (isKeyWithType(value, 'contribute', 'function') ||
      isKeyWithType(value, 'readSnapshot', 'function'));
}

/**
 * @param {string} specifier
 * @returns {Promise<Extension|SourceExtension>}
 */
async function loadModule (specifier) {
  try {
    return validateLoadedModule(await import(specifier));
  } catch (cause) {
    // Only the package itself being absent earns the install hint. A dependency missing INSIDE it
    // raises the same code, and naming the wrong package there would send the reader in a circle.
    if (specifier === liggarePath && isErrorWithCode(cause) && cause.code === 'ERR_MODULE_NOT_FOUND' &&
        String(cause).includes(`'${liggarePath}'`)) {
      throw new InputError(
        `The liggare extension is a separate package. Install it next to diarie: npm install --save-dev ${liggarePath}`,
        undefined,
        'ECONFIG',
        { cause }
      );
    }
    throw cause;
  }
}

/**
 * @param {string|SourceExtension} source
 * @returns {Promise<SourceExtension>}
 */
async function loadSource (source) {
  if (typeof source !== 'string') {
    if (!('readSnapshot' in source) || typeof source.readSnapshot !== 'function') {
      throw new InputError(`Missing source reader for "${source.name}"`, undefined, 'ECONFIG');
    }
    return source;
  }
  const path = namedSources.get(source) ?? './extensions/roadmap/index.js';
  const extension = await loadModule(path).catch(cause => {
    if (cause instanceof InputError) throw cause;
    throw new InputError(`Cannot load source extension for "${source}"`, undefined, 'ECONFIG', { cause });
  });
  if (!('readSnapshot' in extension) || typeof extension.readSnapshot !== 'function') {
    throw new InputError(`Missing source reader for "${source}"`, undefined, 'ECONFIG');
  }
  return extension;
}

/**
 * @param {SourceContext} context
 * @param {SourceExtension} [extensionDefinition]
 * @returns {Promise<Snapshot>}
 */
export async function readSource (context, extensionDefinition) {
  const extension = extensionDefinition ?? await loadSource(context.source);
  try {
    const snapshot = await extension.readSnapshot(context);
    assertSnapshot(snapshot);
    return snapshot;
  } catch (cause) {
    const failure = readFailure(cause);
    if (failure) throw failure;
    throw new InputError(
      `Source "${context.source}" returned an invalid extension protocol snapshot: ${String(cause)}`,
      undefined,
      'ECONFIG',
      { cause }
    );
  }
}

/**
 * @param {SourceContext} context
 * @param {SourceExtension} [extensionDefinition]
 * @returns {Promise<boolean>}
 */
export async function detectSource (context, extensionDefinition) {
  const extension = extensionDefinition ?? await loadSource(context.source);
  return extension.detect ? await extension.detect(context) : false;
}

/**
 * Source-specific root overrides stay behind the extension boundary. Without a selection only
 * Diarium is consulted: it is the only source automatic discovery looks for, and importing an
 * optional package on every plain command would make it required.
 *
 * @param {string|SourceExtension} source
 * @returns {Promise<string|undefined>}
 */
async function sourceRootHint (source) {
  const extension = await loadSource(source);
  return extension.rootHint?.({ root: process.cwd() });
}

/**
 * @param {readonly (string|SourceExtension)[]|undefined} sources
 * @returns {Promise<Array<string|undefined>>}
 */
export function sourceRootHints (sources) {
  return Promise.all((sources ?? ['diarium'])
    .filter(source => typeof source !== 'string' || isNamedSource(source))
    .map(source => sourceRootHint(source)));
}

/**
 * @param {SourceContext} context
 * @param {SourceExtension} [extensionDefinition]
 * @returns {Promise<HowEntry>}
 */
export async function describeSource (context, extensionDefinition) {
  const extension = extensionDefinition ?? await loadSource(context.source);
  const guidance = extension.how ? await extension.how(context) : undefined;
  return { name: extension.name, source: context.source, guidance };
}

/**
 * @param {SourceContext} context
 * @param {SourceExtension} [extensionDefinition]
 * @returns {Promise<{report:LintResult,snapshot:Snapshot}>}
 */
export async function lintSource (context, extensionDefinition) {
  const extension = extensionDefinition ?? await loadSource(context.source);
  if (!extension.lintSnapshot) {
    const snapshot = await readSource(context, extension);
    return { report: lintResultFromSnapshot(snapshot, context.source), snapshot };
  }
  try {
    const snapshot = await extension.lintSnapshot(context);
    assertSnapshot(snapshot);
    return { report: lintResultFromSnapshot(snapshot, context.source), snapshot };
  } catch (cause) {
    const failure = readFailure(cause);
    if (failure) throw failure;
    throw new InputError(
      `Source "${context.source}" returned an invalid lint snapshot: ${String(cause)}`,
      undefined,
      'ECONFIG',
      { cause }
    );
  }
}

/**
 * A failure to read files, as opposed to a snapshot of the wrong shape.
 *
 * @param {unknown} cause
 * @returns {InputError|undefined}
 */
function readFailure (cause) {
  if (cause instanceof InputError) return cause;
  if (!isErrorWithCode(cause)) return;
  if (cause.code === 'ENOSOURCE' || cause.code === 'EREAD') return new InputError(String(cause), undefined, cause.code, { cause });
  if ('syscall' in cause) return new InputError(`Cannot read source: ${String(cause)}`, undefined, 'EREAD', { cause });
}

/**
 * @param {SnapshotDiagnostic} diagnostic
 * @returns {string}
 */
function diagnosticMessage ({ at, message }) {
  if (!at) return message;
  return `${at.file}${at.unit === 'line' ? `:${at.start}` : ''}: ${message}`;
}

/**
 * @param {Snapshot} snapshot
 * @param {string} source
 * @returns {LintResult}
 */
function lintResultFromSnapshot (snapshot, source) {
  const errors = snapshot.diagnostics
    .filter(diagnostic => diagnostic.severity === 'error')
    .map(diagnostic => diagnosticMessage(diagnostic));
  const warnings = snapshot.diagnostics
    .filter(diagnostic => diagnostic.severity === 'warning')
    .map(diagnostic => diagnosticMessage(diagnostic));
  const notices = snapshot.diagnostics
    .filter(diagnostic => diagnostic.severity === 'notice')
    .map(diagnostic => diagnosticMessage(diagnostic));
  const incomplete = snapshot.coverage
    .filter(coverage => coverage.state !== 'complete')
    .map(coverage => `${coverage.scope}: ${coverage.claim} (${coverage.state}: ${'reason' in coverage ? coverage.reason : source})`);
  return {
    errors,
    warnings,
    notices,
    fileCount: Number(snapshot.metadata && typeof snapshot.metadata === 'object' && 'fileCount' in snapshot.metadata
      ? snapshot.metadata['fileCount']
      : 0),
    ...(incomplete.length && { incomplete }),
  };
}

/**
 * Only trusted library callers supply implementations. Config can select
 * registered names, never module paths or executable commands.
 *
 * @param {string} root
 * @param {readonly string[]|undefined} sources
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<Extension[]>}
 */
async function resolveContributors (root, sources, requested) {
  const selected = requested ?? await configuredNames(root);
  if (!selected.length) return [];
  /** @type {Map<string, Extension>} */
  const registry = new Map();
  const names = selected.map(extension => {
    if (typeof extension === 'string') return extension;
    if (registry.has(extension.name)) {
      throw new InputError(`Duplicate extension "${extension.name}"`, undefined, 'ECONFIG');
    }
    registry.set(extension.name, extension);
    return extension.name;
  });
  const unknown = names.find(name => !registry.has(name) && !builtIns.has(name));
  if (unknown !== undefined) throw new InputError(`Unknown extension "${unknown}"`, undefined, requested ? 'EUSAGE' : 'ECONFIG');

  const primary = new Set(sources?.filter(source => isNamedSource(source)));
  const ordered = await resolvePluginsInOrder(names, async name => {
    const extension = registry.get(name);
    if (extension) return extension;
    const modulePath = builtIns.get(name);
    if (!modulePath) throw new Error(`Missing dependency "${name}"`);
    const loaded = await loadModule(modulePath);
    if (!('contribute' in loaded) || typeof loaded.contribute !== 'function') throw new Error(`Missing contribution method for "${name}"`);
    return loaded;
  }).catch(cause => {
    // plugin-importer wraps what a loader throws, and the install hint is inside.
    const known = findCauseByReference(cause, InputError);
    if (known) throw known;
    throw new InputError(`Cannot load extensions: ${String(cause)}`, undefined, 'ECONFIG', { cause });
  });
  return ordered.filter(extension => !primary.has(extension.name));
}

/**
 * @param {string} root
 * @param {readonly string[]} sources
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<HowEntry[]>}
 */
export async function describeContributors (root, sources, requested) {
  const extensions = await resolveContributors(root, sources, requested);
  return Promise.all(extensions.map(async extension => ({
    name: extension.name,
    guidance: extension.how ? await extension.how({ root }) : undefined,
  })));
}

/**
 * @param {string} root
 * @param {readonly string[]} sources
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<LintResult[]>}
 */
export async function lintContributors (root, sources, requested) {
  const extensions = await resolveContributors(root, sources, requested);
  /** @type {LintResult[]} */
  const reports = [];
  for (const extension of extensions) {
    if (extension.lintTasks) reports.push(await extension.lintTasks({ root, sources }));
  }
  return reports;
}

/**
 * @param {Context} context
 * @param {Array<string|Extension>} [requested]
 * @returns {Promise<Contribution[]>}
 */
export async function contribute (context, requested) {
  const ordered = await resolveContributors(context.root, context.sources, requested);
  /** @type {Contribution[]} */
  const results = [];
  for (const extension of ordered) {
    const { name } = extension;
    try {
      const output = await extension.contribute(context);
      results.push({ ...output, name });
    } catch (err) {
      results.push({ name, code: name === 'liggare' ? 'ELIGGARE' : 'EEXTENSION', error: String(err) });
    }
  }
  return results;
}
