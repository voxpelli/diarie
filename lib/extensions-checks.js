/**
 * Shapes Diarie checks for its own sake. They are not part of `diarie/extensions`, since an extension
 * author has the types and never needs to parse these.
 */

import { isObject, typesafeIsArray } from '@voxpelli/typed-utils';
import { z } from 'zod';

import { parseContribution } from './extensions-contract.js';
import { extensionKey, extensionPackage } from './extensions-packages.js';
import { factKeyDisplay, factKeyToken } from './extensions-projection-ids.js';
import { inputEffect, sourceExcerpt } from './source-diagnostics.js';

/** @import { ContributorContext, ContributorOutput, ExtensionAbout, ExtensionPlugin, HowDescription, LintResult } from './extensions-contract-types.d.ts' */

/**
 * A hook the loader would skip must not pass conformance or validation.
 *
 * @param {unknown} value
 * @returns {ExtensionPlugin<unknown>}
 */
export function validateExtension (value) {
  assertHooks(value);
  return value;
}

/**
 * @param {unknown} value
 * @returns {asserts value is ExtensionPlugin<unknown>}
 */
function assertHooks (value) {
  if (!isObject(value) || typeof value['name'] !== 'string') throw new TypeError('Expected an extension with a name');
  const { dependencies } = value;
  if (dependencies !== undefined) {
    if (!typesafeIsArray(dependencies)) throw new TypeError('dependencies must be an array of extension names');
    const key = extensionKey(value['name']);
    for (const name of dependencies) {
      if (typeof name !== 'string') throw new TypeError('dependencies must be an array of extension names');
      if (extensionPackage(name) === undefined) throw new TypeError(`dependencies: "${name}" cannot name an extension`);
      if (extensionKey(name) === key) throw new TypeError(`dependencies: "${value['name']}" cannot depend on itself as "${name}"`);
    }
  }
  for (const hook of ['readSnapshot', 'contribute', 'lintTasks', 'lintSnapshot', 'how', 'parseSettings']) {
    if (value[hook] !== undefined && typeof value[hook] !== 'function') throw new TypeError(`${hook} must be a function`);
  }
  if (value['lintSnapshot'] && !value['readSnapshot']) {
    throw new TypeError('lintSnapshot() needs readSnapshot(). Use lintTasks() to check other sources.');
  }
  if (!value['readSnapshot'] && !value['contribute'] && !value['lintTasks']) {
    throw new TypeError('expected readSnapshot(), contribute() or lintTasks()');
  }
}

const singleLine = z.string().trim().regex(/^[^\r\n]+$/, 'Expected a single line of text');

/** Not strict: it is read from an extension, which has much else. */
const extensionAbout = z.object({
  displayName: singleLine.optional(),
  description: singleLine.optional(),
  url: z.url({ protocol: /^https?$/ }).optional(),
});

const howDescription = z.object({
  covers: z.array(z.string()),
  limitations: z.array(z.object({
    description: z.string(),
    effect: inputEffect.optional(),
    locations: z.array(z.object({ file: z.string().min(1), line: z.int().positive() }).strict()).optional(),
    additionalLocations: z.int().nonnegative().optional(),
  }).strict()),
  files: z.array(z.string().min(1)).optional(),
}).strict();

const lintResult = z.object({
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  notices: z.array(z.string()),
  fileCount: z.int().nonnegative(),
  incomplete: z.array(z.string()).optional(),
  excerpts: z.array(sourceExcerpt).optional(),
}).strict();

/**
 * @param {unknown} extension
 * @returns {ExtensionAbout} Only what the extension states.
 */
export function parseAbout (extension) {
  const { description, displayName, url } = extensionAbout.parse(extension);
  return {
    ...(displayName !== undefined && { displayName }),
    ...(description !== undefined && { description }),
    ...(url !== undefined && { url }),
  };
}

/**
 * @param {unknown} value
 * @returns {HowDescription}
 */
export function parseHow (value) {
  const guidance = howDescription.parse(value);
  // Keep the extension's order within each group. A lost source matters
  // before examples of prose and tables the reader can consult separately.
  guidance.limitations.sort((a, b) => Number(!!b.effect) - Number(!!a.effect));
  return guidance;
}

/**
 * @param {unknown} value
 * @returns {LintResult}
 */
export function parseLintResult (value) {
  return lintResult.parse(value);
}

/**
 * A well-formed contribution may still name a task the project never declared.
 * Build the index once for all the contributors to this read.
 *
 * @param {ContributorContext['facts']} facts
 * @returns {(value:unknown) => ContributorOutput}
 */
export function contributionParser (facts) {
  const declared = new Set(facts.flatMap(fact => fact.kind === 'declaration' ? [factKeyToken(fact.key)] : []));
  return value => {
    const output = parseContribution(value);
    const stray = output.observations?.find(({ about }) => !declared.has(factKeyToken(about)));
    if (stray) throw new TypeError(`evidence about "${factKeyDisplay(stray.about)}", which no extension declares`);
    return output;
  };
}
