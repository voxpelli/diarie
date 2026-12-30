import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { resolvePluginsInOrder } from 'plugin-importer';
import { findCauseByReference, messageWithCauses } from 'pony-cause';
import { prettifyError } from 'zod';
import {
  isErrorWithCode, isKeyWithType, isObject, typesafeIsArray,
} from '@voxpelli/typed-utils';

import { parseSnapshot } from './extensions-contract.js';
import { frozenCopy, withDeadline } from './extensions-limit.js';
import { extensionPackage, importExtensionPackage, isInstalledInProject } from './extensions-packages.js';
import { locationLabel } from './extensions-projection.js';
import { InputError } from './utils/errors.js';
import { isPresent } from './utils/files.js';
import {
  contributionParser, parseAbout, parseHow, parseLintResult,
} from './extensions-checks.js';

/**
 * @import {
 *   ChecklistObservationPayload,
 *   ContributorContext,
 *   ContributorOutput,
 *   ExtensionAbout,
 *   ExtensionContext,
 *   ExtensionPlugin,
 *   Fact,
 *   HowDescription,
 *   LintResult,
 *   Snapshot,
 *   SnapshotDiagnostic,
 * } from './extensions-contract-types.d.ts'
 */
/** @import { ZodError } from 'zod' */
/** @import { GlobalId, Priority, Status, TaskType } from './schema.js' */

export const CONFIG_FILE = 'diarie.config.json';

const builtIns = new Map([
  ['diarium', './extensions/diarium/index.js'],
  ['roadmap', './extensions/roadmap/index.js'],
  ['hello-world', './extensions/hello-world/index.js'],
]);

/**
 * @typedef {ExtensionPlugin<unknown>} AnyExtension Only the extension itself knows the type of its settings.
 * @typedef {string|AnyExtension|[extension: string|AnyExtension, settings: unknown]} ExtensionEntry
 */

/**
 * @typedef Choice
 * @property {string} name
 * @property {AnyExtension} [definition]
 * @property {unknown} [settings]
 * @property {boolean} [checked] The settings are Diarie's own, so they need no check.
 * @property {boolean} [named] Asked for by the caller, and not only by the project's config.
 */

/**
 * @typedef {Selected & {snapshot: Snapshot|undefined}} ExtensionRead
 * @typedef Selected
 * @property {AnyExtension} extension
 * @property {unknown} settings
 */

/**
 * What two ways to write one extension have in common.
 *
 * @param {string} name
 * @returns {string}
 */
export function extensionKey (name) {
  return builtIns.has(name) ? name : extensionPackage(name) ?? name;
}

/**
 * @param {readonly ExtensionEntry[]} entries
 * @param {'ECONFIG'|'EUSAGE'} code What a repeated one is.
 * @returns {Map<string, Choice>} By what `extensionKey()` says.
 */
export function chosen (entries, code) {
  /** @type {Map<string, Choice>} */
  const choices = new Map();
  for (const entry of entries) {
    const [extension, settings] = Array.isArray(entry) ? entry : [entry];
    const name = typeof extension === 'string' ? extension : extension.name;
    const key = extensionKey(name);
    if (choices.has(key)) throw new InputError(`Repeated extension "${name}"`, undefined, code);
    choices.set(key, {
      name,
      named: code === 'EUSAGE',
      ...(typeof extension !== 'string' && { definition: extension }),
      ...(settings !== undefined && { settings }),
    });
  }
  return choices;
}

/**
 * @param {unknown} value
 * @returns {value is string|[string, Record<string, unknown>]}
 */
function isConfigEntry (value) {
  return typeof value === 'string' ||
    (typesafeIsArray(value) && value.length === 2 && typeof value[0] === 'string' && isObject(value[1]));
}

/**
 * @param {string} root
 * @returns {Promise<Map<string, Choice>>}
 */
export async function configuredExtensions (root) {
  const path = join(root, CONFIG_FILE);
  /** @type {unknown} */
  let config;
  try {
    const text = await readFile(path, 'utf8');
    config = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    if (isErrorWithCode(err) && err.code === 'ENOENT' && !isPresent(path)) return new Map();
    throw new InputError(`Cannot read ${path}: ${String(err)}`, undefined, 'ECONFIG');
  }
  /** @type {unknown} */
  const entries = isObject(config) && Object.keys(config).length === 1 ? config['extensions'] : undefined;
  if (!typesafeIsArray(entries) || !entries.every(entry => isConfigEntry(entry))) {
    throw new InputError(`Expected only an extensions array in ${path}, of names or [name, settings]`, undefined, 'ECONFIG');
  }
  return chosen(entries, 'ECONFIG');
}

/**
 * @typedef {ChecklistObservationPayload & {
 *   source: {file:string,line?:number},
 *   about?: string
 * }} ChecklistItem The line is absent when the source gave only an offset.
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
 * @property {Array<'tasks'|'information'|'validation'>} provides
 * @property {HowDescription|undefined} [guidance]
 * @property {string} [error] Why there is no guidance, when asking for it failed.
 * @property {string} [code] Machine-readable cause of a failed guidance hook.
 * @typedef {(ContributorOutput & {name:string,error?:never}) | {name:string,code:string,error:string,reminders?:never,messages?:never,coverage?:never,observations?:never}} Contribution
 */

/**
 * @param {unknown} module
 * @returns {AnyExtension}
 */
function validateLoadedModule (module) {
  return validateExtension(isObject(module) ? module['default'] : undefined);
}

/**
 * @param {unknown} definition
 * @returns {AnyExtension}
 */
function validateExtension (definition) {
  if (!isLoadedExtension(definition)) {
    throw new TypeError('Expected an extension with a name and a readSnapshot, contribute or lintTasks method');
  }
  return definition;
}

/**
 * @param {unknown} value
 * @returns {value is AnyExtension}
 */
function isLoadedExtension (value) {
  return isKeyWithType(value, 'name', 'string') &&
    (isKeyWithType(value, 'contribute', 'function') ||
      isKeyWithType(value, 'readSnapshot', 'function') ||
      isKeyWithType(value, 'lintTasks', 'function'));
}

/**
 * @param {string} packageName
 * @param {string|undefined} root Left out when the project has no say in what code runs.
 * @returns {Promise<AnyExtension>}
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
 * @param {Choice} choice
 * @param {AnyExtension} extension
 * @param {string} root
 * @param {number|undefined} timeout
 * @returns {Promise<unknown>}
 */
async function settingsOf ({ checked, name, settings }, extension, root, timeout) {
  if (checked || settings === undefined) return settings;
  const { parseSettings } = extension;
  if (!parseSettings) throw new InputError(`The extension "${name}" takes no settings`, undefined, 'ECONFIG');
  try {
    return await withDeadline(signal => parseSettings.call(extension, settings, { root, signal }), timeout);
  } catch (cause) {
    if (cause instanceof InputError) throw cause;
    const reason = isZodError(cause) ? `\n${prettifyError(cause)}` : ` ${String(cause)}`;
    throw new InputError(`Invalid settings for the extension "${name}":${reason}`, undefined, 'ECONFIG', { cause });
  }
}

/**
 * Only trusted library callers supply implementations. Config and flags give names, never module
 * paths or executable commands.
 *
 * @param {string} root
 * @param {Map<string, Choice>} choices
 * @param {number} [timeout]
 * @returns {Promise<Selected[]>} With what they depend on, which comes first.
 */
export async function loadExtensions (root, choices, timeout) {
  if (!choices.size) return [];
  const all = [...choices.values()];
  // A clone can bring both the config and the package it names. Only a name from outside it is consent.
  // What an extension depends on is only trusted here when no name came from the config.
  const trusted = isInstalledInProject(root);
  const allNamed = all.every(({ name, named }) => named || builtIns.has(name));
  /** @type {Map<AnyExtension, Choice>} */
  const loaded = new Map();
  const ordered = await resolvePluginsInOrder(all.map(({ name }) => name), async name => {
    const choice = choices.get(extensionKey(name));
    const builtIn = builtIns.get(name);
    const packageName = extensionPackage(name);
    if (packageName === undefined) {
      // A dependency is the extension's own choice, so a bad one is not the caller's usage error.
      throw new InputError(
        `"${name}" cannot name an extension. Use a package name such as foo or diarie-foo`,
        undefined,
        choice?.named ? 'EUSAGE' : 'ECONFIG'
      );
    }
    const mayLookInProject = trusted || (choice ? choice.named : allNamed);
    const extension = choice?.definition
      ? validateExtension(choice.definition)
      : (builtIn ? validateLoadedModule(await import(builtIn)) : await loadPackage(packageName, mayLookInProject ? root : undefined));
    if (choice) loaded.set(extension, choice);
    return extension;
  }).catch((/** @type {unknown} */ cause) => {
    throw loadFailure('Cannot load extensions', cause);
  });
  /** @type {Selected[]} */
  const selected = [];
  for (const extension of new Set(ordered)) {
    const choice = loaded.get(extension);
    selected.push({ extension, settings: choice && await settingsOf(choice, extension, root, timeout) });
  }
  return selected;
}

/**
 * An error with what caused it. `fetch` only says that it failed, and the reason is in its cause.
 * An extension can have put the cause in its own message, so say nothing twice.
 *
 * @param {unknown} err
 * @returns {string}
 */
function reasonOf (err) {
  let reason = String(err);
  let cause = err;
  for (let depth = 0; depth < 5; depth++) {
    cause = cause instanceof Error ? cause.cause : undefined;
    if (!(cause instanceof Error)) break;
    // A failed command has its output last. Several refused addresses have only a code.
    const text = isZodError(cause)
      ? prettifyError(cause)
      : (cause.message.trim().split('\n').at(-1) || (isErrorWithCode(cause) ? String(cause.code) : ''));
    if (text && !reason.includes(text)) reason += `: ${text}`;
  }
  return reason;
}

/**
 * What an extension that states tasks threw, as an error the CLI can report. A failure to answer is
 * `EREAD`. A snapshot of the wrong shape is the extension's own fault, `ECONFIG`.
 *
 * @param {string} name
 * @param {unknown} cause
 * @returns {InputError}
 */
function readFailure (name, cause) {
  if (cause instanceof InputError) return cause;
  if (isZodError(cause)) {
    return new InputError(`The extension "${name}" gave an invalid answer:\n${prettifyError(cause)}`, undefined, 'ECONFIG', { cause });
  }
  const code = isErrorWithCode(cause) && cause.code === 'ENOSOURCE' ? 'ENOSOURCE' : 'EREAD';
  const remedy = builtIns.has(name) ? '' : '. To go without it, name the extensions to use with --only';
  const reason = reasonOf(cause).replace(/^Error: /, '').replace(/\.$/, '');
  return new InputError(`Cannot read the tasks of "${name}": ${reason}${remedy}`, undefined, code, { cause });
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
 * @typedef {Pick<ExtensionContext, 'root'|'version'>} Reading
 */

/**
 * Run one hook of an extension that states tasks. Its failure ends the run: an unreadable source is
 * not an empty one.
 *
 * @template T
 * @param {Selected} selected
 * @param {Reading} reading
 * @param {number|undefined} timeout
 * @param {(context: ExtensionContext<unknown>) => T|Promise<T>} hook
 * @returns {Promise<T>}
 */
async function callReader ({ extension, settings }, reading, timeout, hook) {
  try {
    return await withDeadline(signal => hook({ ...reading, settings, signal }), timeout);
  } catch (cause) {
    throw readFailure(extension.name, cause);
  }
}

/**
 * @param {Selected} selected
 * @param {Reading} reading
 * @param {number} [timeout]
 * @returns {Promise<Snapshot|undefined>} Nothing when it states no tasks.
 */
export async function readTasks (selected, reading, timeout) {
  const { extension } = selected;
  if (!extension.readSnapshot) return;
  return callReader(selected, reading, timeout, async context => {
    const snapshot = await extension.readSnapshot?.(context);
    // Keep the parsed facts. An extension may reuse its arrays in later hooks.
    return parseSnapshot(snapshot);
  });
}

/**
 * @param {Selected} selected
 * @param {Reading} reading
 * @param {number} [timeout]
 * @returns {Promise<HowEntry>}
 */
export async function describeExtension (selected, reading, timeout) {
  const { extension, settings } = selected;
  const { name } = extension;
  /** @type {HowEntry['provides']} */
  const provides = [];
  if (extension.readSnapshot) provides.push('tasks');
  if (extension.contribute) provides.push('information');
  if (extension.lintTasks) provides.push('validation');
  /** @type {ExtensionAbout} */
  let about = {};
  /**
   * @param {ExtensionContext<unknown>} context
   * @returns {Promise<HowEntry>}
   */
  const describe = async context => {
    about = parseAbout(extension);
    return { name, provides, ...about, guidance: extension.how && parseHow(await extension.how(context)) };
  };
  if (extension.readSnapshot) return callReader(selected, reading, timeout, describe);
  try {
    return await withDeadline(signal => describe({ ...reading, settings, signal }), timeout);
  } catch (err) {
    return { name, provides, ...about, code: contributionCode(err), error: failureText(err) };
  }
}

/**
 * @param {Selected} selected
 * @param {Reading} reading
 * @param {number} [timeout]
 * @returns {Promise<{report:LintResult,snapshot:Snapshot}|undefined>} Nothing when it states no tasks.
 */
export async function lintSnapshot (selected, reading, timeout) {
  const { extension } = selected;
  if (!extension.readSnapshot) return;
  const snapshot = await callReader(selected, reading, timeout, async context => {
    const answer = await (extension.lintSnapshot ? extension.lintSnapshot(context) : extension.readSnapshot?.(context));
    return parseSnapshot(answer);
  });
  return { report: lintResultFromSnapshot(snapshot), snapshot };
}

/**
 * @typedef {Reading & {facts:Fact[],items:ChecklistItem[],tasks:Task[]}} StatedProject
 */

/**
 * Clone once so shared facts keep their identity. Each hook sees the
 * combined project and only its own snapshot, even for repeated providers.
 *
 * @param {readonly ExtensionRead[]} entries
 * @param {StatedProject} project
 * @returns {Array<{extension:AnyExtension,context:Omit<ContributorContext<unknown>, 'signal'>}>}
 */
function projectContexts (entries, { facts, items, root, tasks, version }) {
  if (!entries.length) return [];
  const { snapshots, ...stated } = frozenCopy({
    facts, items, tasks, snapshots: entries.map(entry => entry.snapshot),
  });
  return entries.map(({ extension, settings }, index) => ({
    extension,
    context: { root, version, settings, ...stated, snapshot: snapshots[index] },
  }));
}

/**
 * @param {readonly ExtensionRead[]} selected
 * @param {StatedProject} project
 * @param {number} [timeout]
 * @returns {Promise<LintResult[]>}
 */
export async function lintExtensions (selected, project, timeout) {
  const checks = selected.filter(({ extension }) => extension.lintTasks);
  /** @type {LintResult[]} */
  const reports = [];
  for (const { context, extension } of projectContexts(checks, project)) {
    try {
      reports.push(await withDeadline(async signal => parseLintResult(await extension.lintTasks?.({ ...context, signal })), timeout));
    } catch (err) {
      // A check that did not run is not a check that passed.
      reports.push({ errors: [], warnings: [], notices: [], fileCount: 0, incomplete: [`${extension.name}: its check failed: ${failureText(err)}`] });
    }
  }
  return reports;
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
 * @returns {LintResult}
 */
function lintResultFromSnapshot (snapshot) {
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
    .map(coverage => `${coverage.scope}: ${coverage.claim} (${coverage.state}: ${coverage.reason})`);
  return {
    errors,
    warnings,
    notices,
    fileCount: snapshot.metadata?.fileCount ?? 0,
    ...(incomplete.length && { incomplete }),
  };
}

/**
 * @param {unknown} err
 * @returns {string}
 */
function failureText (err) {
  return isZodError(err) ? `invalid answer:\n${prettifyError(err)}` : reasonOf(err);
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
 * Extensions see a frozen copy, so nothing they add can change what is ready. What they return is
 * checked, and a failure is an entry of its own beside the answer.
 *
 * @param {readonly ExtensionRead[]} selected
 * @param {StatedProject} project
 * @param {number} [timeout]
 * @returns {Promise<Contribution[]>}
 */
export async function contribute (selected, project, timeout) {
  const contributors = selected.filter(({ extension }) => extension.contribute);
  if (!contributors.length) return [];
  const parseContribution = contributionParser(project.facts);
  /** @type {Contribution[]} */
  const results = [];
  for (const { context, extension } of projectContexts(contributors, project)) {
    const { name } = extension;
    try {
      const output = await withDeadline(
        async signal => parseContribution(await extension.contribute?.({ ...context, signal })),
        timeout
      );
      results.push({ ...output, name });
    } catch (err) {
      results.push({ name, code: contributionCode(err), error: failureText(err) });
    }
  }
  return results;
}
