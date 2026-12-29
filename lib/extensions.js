import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { resolvePluginsInOrder } from 'plugin-importer';
import { findCauseByReference, messageWithCauses } from 'pony-cause';
import { prettifyError } from 'zod';
import {
  isErrorWithCode, isKeyWithType, isObject, isStringArray,
} from '@voxpelli/typed-utils';

import { parseAbout, parseHow, parseLintResult } from './extensions-checks.js';
import { assertSnapshot, parseContribution } from './extensions-contract.js';
import { frozenCopy, withDeadline } from './extensions-limit.js';
import { factKeyDisplay, factKeyToken } from './extensions-projection-ids.js';
import { locationLabel } from './extensions-projection.js';
import { InputError } from './utils/errors.js';
import {
  extensionPackage, importExtensionPackage, isInstalledInProject, isPackageSource,
} from './extensions-packages.js';

/**
 * @import {
 *   ContributorContext,
 *   ContributorOutput,
 *   ContributorPlugin,
 *   ExtensionAbout,
 *   HowDescription,
 *   LintResult,
 *   Reminder,
 *   Snapshot,
 *   SnapshotDiagnostic,
 *   SourceContext,
 *   SourcePlugin,
 * } from './extensions-contract-types.d.ts'
 */
/** @import { ZodError } from 'zod' */
/** @import { GlobalId, Priority, Status, TaskType } from './schema.js' */

const builtIns = new Map([
  ['hello-world', './extensions/hello-world/index.js'],
]);

const builtInSources = new Map([
  ['diarium', './extensions/diarium/index.js'],
]);

/** A short name from before packages could be named. New ones are given in full. */
const sourceAliases = new Map([
  ['liggare', 'diarie-liggare'],
]);

/**
 * @param {string} source
 * @returns {boolean}
 */
export function isNamedSource (source) {
  return builtInSources.has(source) || sourceAliases.has(source) || isPackageSource(source);
}

/**
 * What two ways to write one source have in common. A file has no such key.
 *
 * @param {string} source
 * @returns {string}
 */
export function sourceKey (source) {
  return builtInSources.has(source) ? source : extensionPackage(source) ?? source;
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
 * @property {string[]} [answered] Claims that it is done, each followed by why it is still open.
 * @property {string} [reopened] The day it was last opened again, in UTC.
 * @property {string} [description]
 * @property {string} [url] Where to read it, when the source is not a file.
 * @typedef {ExtensionAbout & HowDetails} HowEntry
 * @typedef HowDetails
 * @property {string} name
 * @property {string} [source]
 * @property {HowDescription|undefined} [guidance]
 * @property {string} [error] Why there is no guidance, when asking for it failed.
 * @typedef {(ContributorOutput & {name:string,error?:never}) | {name:string,code:string,error:string,due?:never,messages?:never,coverage?:never,observations?:never}} Contribution
 */

/**
 * @param {unknown} module
 * @returns {ContributorPlugin|SourcePlugin}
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
 * @returns {value is ContributorPlugin|SourcePlugin}
 */
function isLoadedExtension (value) {
  return isKeyWithType(value, 'name', 'string') &&
    (isKeyWithType(value, 'contribute', 'function') ||
      isKeyWithType(value, 'readSnapshot', 'function'));
}

/**
 * @param {string} packageName
 * @param {string|undefined} root Left out when the project has no say in what code runs.
 * @returns {Promise<ContributorPlugin|SourcePlugin>}
 */
async function loadPackage (packageName, root) {
  const module = await importExtensionPackage(packageName, root);
  if (module === undefined && root === undefined) {
    throw new InputError(
      `diarie.config.json asks for ${packageName}, which is not installed beside Diarie. Diarie does not run code from a project it is not installed in. ` +
      `Name it with --extension ${packageName}, or skip it with --no-extensions`,
      undefined,
      'EUNTRUSTED'
    );
  }
  if (module === undefined) {
    throw new InputError(
      `The extension package ${packageName} is not installed. Install it in the project: npm install --save-dev ${packageName}`,
      undefined,
      'ECONFIG'
    );
  }
  const extension = validateLoadedModule(module);
  // The name labels what it says, so it must not pass for another extension.
  if (extensionPackage(extension.name) !== packageName) {
    throw new TypeError(`The package ${packageName} calls itself "${extension.name}"`);
  }
  return extension;
}

/**
 * @param {string|SourcePlugin} source
 * @param {string} root
 * @returns {Promise<SourcePlugin>}
 */
async function loadSource (source, root) {
  if (typeof source !== 'string') {
    if (!('readSnapshot' in source) || typeof source.readSnapshot !== 'function') {
      throw new InputError(`Missing source reader for "${source.name}"`, undefined, 'ECONFIG');
    }
    return source;
  }
  const packageName = sourceAliases.get(source) ?? (isPackageSource(source) ? extensionPackage(source) : undefined);
  /** @type {ContributorPlugin|SourcePlugin} */
  let extension;
  try {
    extension = packageName === undefined
      ? validateLoadedModule(await import(builtInSources.get(source) ?? './extensions/roadmap/index.js'))
      : await loadPackage(packageName, root);
  } catch (cause) {
    throw loadFailure(`Cannot load source extension for "${source}"`, cause);
  }
  if (!('readSnapshot' in extension) || typeof extension.readSnapshot !== 'function') {
    throw new InputError(`Missing source reader for "${source}"`, undefined, 'ECONFIG');
  }
  return extension;
}

/**
 * @param {string} message
 * @param {unknown} cause
 * @returns {InputError}
 */
function loadFailure (message, cause) {
  // plugin-importer wraps what a loader throws, and the install hint is inside.
  const known = findCauseByReference(cause, InputError);
  if (known) return known;
  const reason = cause instanceof Error ? messageWithCauses(cause) : String(cause);
  return new InputError(`${message}: ${reason}`, undefined, 'ECONFIG', { cause });
}

/**
 * What a hook of a selected source threw, as an error the CLI can report. A failure to answer is
 * `EREAD`. A snapshot of the wrong shape is the extension's own fault, `ECONFIG`.
 *
 * @param {string} source
 * @param {unknown} cause
 * @returns {InputError}
 */
function sourceFailure (source, cause) {
  if (cause instanceof InputError) return cause;
  if (isZodError(cause)) {
    return new InputError(
      `Source "${source}" returned an invalid answer:\n${prettifyError(cause)}`,
      undefined,
      'ECONFIG',
      { cause }
    );
  }
  const code = isErrorWithCode(cause) && cause.code === 'ENOSOURCE' ? 'ENOSOURCE' : 'EREAD';
  return new InputError(`Cannot read source "${source}": ${String(cause)}`, undefined, code, { cause });
}

/**
 * An extension may bring its own copy of zod, so `instanceof` would miss its errors.
 *
 * @param {unknown} value
 * @returns {value is ZodError}
 */
function isZodError (value) {
  return value instanceof Error && value.name === 'ZodError' && 'issues' in value && Array.isArray(value.issues);
}

/**
 * Run one hook of a selected source. Unlike a contributor's, its failure ends the run: an unreadable
 * source is not an empty one.
 *
 * @template T
 * @param {SourceContext} context
 * @param {number|undefined} timeout
 * @param {(context:SourceContext) => T|Promise<T>} hook
 * @returns {Promise<T>}
 */
async function callSource (context, timeout, hook) {
  try {
    return await withDeadline(signal => hook({ ...context, signal }), timeout);
  } catch (cause) {
    throw sourceFailure(context.source, cause);
  }
}

/**
 * @param {SourceContext} context
 * @param {SourcePlugin} [extensionDefinition]
 * @param {number} [timeout]
 * @returns {Promise<Snapshot>}
 */
export async function readSource (context, extensionDefinition, timeout) {
  const extension = extensionDefinition ?? await loadSource(context.source, context.root);
  return callSource(context, timeout, async next => {
    const snapshot = await extension.readSnapshot(next);
    assertSnapshot(snapshot);
    return snapshot;
  });
}

/**
 * @param {SourceContext} context
 * @param {SourcePlugin} [extensionDefinition]
 * @param {number} [timeout]
 * @returns {Promise<boolean>}
 */
export async function detectSource (context, extensionDefinition, timeout) {
  const extension = extensionDefinition ?? await loadSource(context.source, context.root);
  return callSource(context, timeout, next => extension.detect ? extension.detect(next) : false);
}

/**
 * Source-specific root overrides stay behind the extension boundary. Without a selection only
 * Diarium is consulted: it is the only source automatic discovery looks for, and importing an
 * optional package on every plain command would make it required.
 *
 * @param {string|SourcePlugin} source
 * @param {number|undefined} timeout
 * @returns {Promise<string|undefined>}
 */
async function sourceRootHint (source, timeout) {
  const root = process.cwd();
  const extension = await loadSource(source, root);
  const name = typeof source === 'string' ? source : source.name;
  const hint = await callSource({ root, source: name }, timeout, () => extension.rootHint?.({ root }));
  if (hint !== undefined && typeof hint !== 'string') {
    throw new InputError(`Source "${name}" returned a root that is not a path`, undefined, 'ECONFIG');
  }
  return hint;
}

/**
 * @param {readonly (string|SourcePlugin)[]|undefined} sources
 * @param {number} [timeout]
 * @returns {Promise<Array<string|undefined>>}
 */
export function sourceRootHints (sources, timeout) {
  return Promise.all((sources ?? ['diarium'])
    .filter(source => typeof source !== 'string' || isNamedSource(source))
    .map(source => sourceRootHint(source, timeout)));
}

/**
 * @param {SourceContext} context
 * @param {SourcePlugin} [extensionDefinition]
 * @param {number} [timeout]
 * @returns {Promise<HowEntry>}
 */
export async function describeSource (context, extensionDefinition, timeout) {
  const extension = extensionDefinition ?? await loadSource(context.source, context.root);
  return callSource(context, timeout, async next => ({
    name: extension.name,
    ...parseAbout(extension),
    source: context.source,
    guidance: extension.how && parseHow(await extension.how(next)),
  }));
}

/**
 * @param {SourceContext} context
 * @param {SourcePlugin} [extensionDefinition]
 * @param {number} [timeout]
 * @returns {Promise<{report:LintResult,snapshot:Snapshot}>}
 */
export async function lintSource (context, extensionDefinition, timeout) {
  const extension = extensionDefinition ?? await loadSource(context.source, context.root);
  const snapshot = await callSource(context, timeout, async next => {
    const answer = await (extension.lintSnapshot ? extension.lintSnapshot(next) : extension.readSnapshot(next));
    assertSnapshot(answer);
    return answer;
  });
  return { report: lintResultFromSnapshot(snapshot, context.source), snapshot };
}

/**
 * @param {SnapshotDiagnostic} diagnostic
 * @returns {string}
 */
function diagnosticMessage ({ at, message }) {
  if (!at) return message;
  return `${locationLabel(at)}: ${message}`;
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
 * Only trusted library callers supply implementations. Config and flags give names, never module
 * paths or executable commands.
 *
 * @param {string} root
 * @param {readonly string[]|undefined} sources
 * @param {Array<string|ContributorPlugin>} [requested]
 * @returns {Promise<ContributorPlugin[]>}
 */
async function resolveContributors (root, sources, requested) {
  const selected = requested ?? await configuredNames(root);
  if (!selected.length) return [];
  /** @type {Map<string, ContributorPlugin>} */
  const registry = new Map();
  const names = selected.map(extension => {
    if (typeof extension === 'string') return extension;
    if (registry.has(extension.name)) {
      throw new InputError(`Duplicate extension "${extension.name}"`, undefined, 'ECONFIG');
    }
    registry.set(extension.name, extension);
    return extension.name;
  });
  // A clone can bring both the config and the package it names. Only a name from outside it is consent.
  const lookIn = requested || isInstalledInProject(root) ? root : undefined;
  const ordered = await resolvePluginsInOrder(names, async name => {
    const extension = registry.get(name);
    if (extension) return extension;
    const builtIn = builtIns.get(name);
    const packageName = extensionPackage(name);
    if (packageName === undefined) {
      // A dependency is the extension's own choice, so a bad one is not the caller's usage error.
      const code = requested && names.includes(name) ? 'EUSAGE' : 'ECONFIG';
      throw new InputError(`"${name}" cannot name an extension. Use a package name such as foo or diarie-foo`, undefined, code);
    }
    const loaded = builtIn ? validateLoadedModule(await import(builtIn)) : await loadPackage(packageName, lookIn);
    if (!('contribute' in loaded) || typeof loaded.contribute !== 'function') throw new Error(`Missing contribution method for "${name}"`);
    return loaded;
  }).catch(cause => {
    throw loadFailure('Cannot load extensions', cause);
  });
  // A selected source already states what it has, and `foo` and `diarie-foo` are one extension.
  const primary = new Set(sources?.filter(source => isNamedSource(source)).map(source => extensionPackage(source)));
  return [...new Set(ordered)].filter(extension =>
    registry.has(extension.name) ? !sources?.includes(extension.name) : !primary.has(extensionPackage(extension.name)));
}

/**
 * @param {string} root
 * @param {readonly string[]} sources
 * @param {Array<string|ContributorPlugin>} [requested]
 * @param {number} [timeout]
 * @returns {Promise<HowEntry[]>}
 */
export async function describeContributors (root, sources, requested, timeout) {
  const extensions = await resolveContributors(root, sources, requested);
  return Promise.all(extensions.map(async extension => {
    const { name } = extension;
    /** @type {ExtensionAbout} */
    let about = {};
    try {
      about = parseAbout(extension);
      return {
        name,
        ...about,
        guidance: await withDeadline(async signal => extension.how && parseHow(await extension.how({ root, signal })), timeout),
      };
    } catch (err) {
      return { name, ...about, error: failureText(err) };
    }
  }));
}

/**
 * @param {string} root
 * @param {readonly string[]} sources
 * @param {Array<string|ContributorPlugin>} [requested]
 * @param {number} [timeout]
 * @returns {Promise<LintResult[]>}
 */
export async function lintContributors (root, sources, requested, timeout) {
  const extensions = await resolveContributors(root, sources, requested);
  /** @type {LintResult[]} */
  const reports = [];
  for (const extension of extensions) {
    const { lintTasks, name } = extension;
    if (!lintTasks) continue;
    try {
      reports.push(await withDeadline(
        async signal => parseLintResult(await lintTasks.call(extension, { root, sources, signal })),
        timeout
      ));
    } catch (err) {
      // A check that did not run is not a check that passed.
      reports.push({ errors: [], warnings: [], notices: [], fileCount: 0, incomplete: [`${name}: its check failed: ${failureText(err)}`] });
    }
  }
  return reports;
}

/**
 * @param {unknown} err
 * @returns {string}
 */
function failureText (err) {
  return isZodError(err) ? `invalid answer:\n${prettifyError(err)}` : String(err);
}

/**
 * An extension may name its own failures. A code from the operating system is not one of those.
 *
 * @param {unknown} err
 * @returns {string}
 */
function contributionCode (err) {
  return isErrorWithCode(err) && !('syscall' in err) && /^E[A-Z]+$/.test(String(err.code))
    ? String(err.code)
    : 'EEXTENSION';
}

/**
 * Contributors see a frozen copy, so nothing they do can change what is ready. What they return is
 * checked, and a failure is an entry of its own beside the answer.
 *
 * @param {Omit<ContributorContext, 'signal'>} context
 * @param {Array<string|ContributorPlugin>} [requested]
 * @param {number} [timeout]
 * @returns {Promise<Contribution[]>}
 */
export async function contribute (context, requested, timeout) {
  const ordered = await resolveContributors(context.root, context.sources, requested);
  if (!ordered.length) return [];
  const { facts, items, sources, tasks } = frozenCopy({
    facts: context.facts, items: context.items, sources: context.sources, tasks: context.tasks,
  });
  const declared = new Set(facts.flatMap(fact => fact.kind === 'declaration' ? [factKeyToken(fact.key)] : []));
  /** @type {Contribution[]} */
  const results = [];
  for (const extension of ordered) {
    const { name } = extension;
    try {
      const output = await withDeadline(
        async signal => parseContribution(await extension.contribute({ ...context, facts, items, sources, tasks, signal })),
        timeout
      );
      const stray = output.observations?.find(({ about }) => !declared.has(factKeyToken(about)));
      if (stray) throw new TypeError(`evidence about "${factKeyDisplay(stray.about)}", which no source declares`);
      results.push({ ...output, name });
    } catch (err) {
      results.push({ name, code: contributionCode(err), error: failureText(err) });
    }
  }
  return results;
}
