import { z } from 'zod';
import { PRIORITIES, STATUSES, TASK_TYPES } from './schema-vocabulary.js';
import { sourceExcerpt } from './source-excerpts.js';

/**
 * @import {
 *   ContributorOutput,
 *   EvidenceObservation,
 *   Fact,
 *   FactNamespace,
 *   NativeId,
 *   ProviderId,
 *   Snapshot,
 *   SnapshotMetadata,
 *   TaskPayload,
 * } from './extensions-contract-types.d.ts'
 */

export const PROTOCOL_VERSION = 1;

/**
 * @template {string} T
 * @param {T} value
 * @returns {ProviderId<T>}
 */
export function providerId (value) {
  if (value.length === 0) throw new TypeError('Provider identifier must not be empty');
  // The provider owns this value's provenance; this is the sole provider-brand mint.
  // ast-grep-ignore
  return /** @type {ProviderId<T>} */ (value);
}

/**
 * @template {string} T
 * @param {T} value
 * @returns {NativeId<T>}
 */
export function nativeId (value) {
  if (value.length === 0) throw new TypeError('Native identifier must not be empty');
  // Native IDs are opaque; only the producing provider may mint this compile-time brand.
  // ast-grep-ignore
  return /** @type {NativeId<T>} */ (value);
}

/**
 * @template {string} T
 * @param {T} value
 * @returns {FactNamespace<T>}
 */
export function factNamespace (value) {
  if (value.length === 0) throw new TypeError('Fact namespace must not be empty');
  // This is the sole namespace-brand mint; runtime validation establishes non-emptiness.
  // ast-grep-ignore
  return /** @type {FactNamespace<T>} */ (value);
}

const sourceSpan = z.object({
  file: z.string().min(1),
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  unit: z.enum(['utf8', 'utf16', 'line']),
}).strict()
  .refine(({ end, start }) => end >= start, 'A span must not end before it starts')
  .refine(({ start, unit }) => unit !== 'line' || start >= 1, 'Lines are counted from 1');

const sourceLocation = z.union([sourceSpan, z.object({ file: z.string().min(1) }).strict()]);

const location = z.union([sourceLocation, z.object({ url: z.url({ protocol: /^https?$/ }).regex(/^\S+$/, 'An address has no spaces') }).strict()]);

const key = z.object({
  namespace: z.string().min(1).transform(factNamespace),
  id: z.string().min(1),
}).strict();

const rawTaskPayload = z.object({
  title: z.string().optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  type: z.enum(TASK_TYPES).optional(),
  labels: z.array(z.string()).optional(),
  acceptance_criteria: z.array(z.string()).optional(),
  agent: z.string().optional(),
  updated: z.string().optional(),
  answered: z.array(z.string()).optional(),
  reopened: z.iso.date().optional(),
  description: z.string().optional(),
}).strict();

/**
 * @param {z.infer<typeof rawTaskPayload>} fields
 * @returns {TaskPayload}
 */
function taskPayload (fields) {
  const {
    acceptance_criteria: acceptanceCriteria,
    agent,
    answered,
    description,
    labels,
    priority,
    reopened,
    status,
    title,
    type,
    updated,
  } = fields;
  return {
    ...(title === undefined ? {} : { title }),
    ...(status === undefined ? {} : { status }),
    ...(priority === undefined ? {} : { priority }),
    ...(type === undefined ? {} : { type }),
    ...(labels === undefined ? {} : { labels }),
    ...(acceptanceCriteria === undefined ? {} : { acceptance_criteria: acceptanceCriteria }),
    ...(agent === undefined ? {} : { agent }),
    ...(updated === undefined ? {} : { updated }),
    ...(answered === undefined ? {} : { answered }),
    ...(reopened === undefined ? {} : { reopened }),
    ...(description === undefined ? {} : { description }),
  };
}

const declarationFields = {
  kind: z.literal('declaration'),
  key,
  qualifiedOnly: z.boolean().optional(),
  payload: rawTaskPayload.transform(taskPayload),
  at: location,
};

const declaration = z.discriminatedUnion('entity', [
  z.object({ ...declarationFields, entity: z.literal('task') }).strict(),
  z.object({ ...declarationFields, entity: z.literal('epic') }).strict(),
]);

const rawObservation = z.object({
  kind: z.literal('observation'),
  role: z.literal('checklist'),
  nativeId: z.string().min(1).transform(nativeId),
  about: key.optional(),
  payload: z.object({
    title: z.string(),
    annotation: z.string().min(1).optional(),
    checked: z.boolean(),
    headings: z.array(z.string()),
    links: z.array(z.string()),
    issueRefs: z.array(z.string()),
  }).strict(),
  at: sourceLocation,
}).strict();

const observation = rawObservation.transform(({ about, ...rest }) => ({
  ...rest,
  ...(about === undefined ? {} : { about }),
}));

const relation = z.discriminatedUnion('relation', [
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('depends-on'),
    from: key,
    to: key,
    at: location,
  }).strict(),
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('contains'),
    from: key,
    to: key,
    at: location,
  }).strict(),
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('links-to'),
    fromScope: z.string().min(1),
    toScope: z.string().min(1),
    at: location,
  }).strict(),
]);

const rawDiagnostic = z.object({
  severity: z.enum(['error', 'warning', 'notice']),
  code: z.string().min(1),
  message: z.string().min(1),
  at: z.union([location, sourceExcerpt]).optional(),
  effect: z.enum(['changed', 'omitted']).optional(),
}).strict();

const diagnostic = rawDiagnostic.transform(({ at, effect, ...rest }) => ({
  ...rest,
  ...(at === undefined ? {} : { at }),
  ...(effect === undefined ? {} : { effect }),
}));

const coverage = z.discriminatedUnion('state', [
  z.object({
    scope: z.string().min(1),
    claim: z.string().min(1),
    state: z.literal('complete'),
  }).strict(),
  z.object({
    scope: z.string().min(1),
    claim: z.string().min(1),
    state: z.literal('partial'),
    reason: z.string().min(1),
  }).strict(),
  z.object({
    scope: z.string().min(1),
    claim: z.string().min(1),
    state: z.literal('unknown'),
    reason: z.string().min(1),
  }).strict(),
]);

const rawSnapshotMetadata = z.object({
  fileCount: z.number().int().nonnegative().optional(),
  kind: z.enum(['graph', 'checklist']).optional(),
  validatesGraph: z.boolean().optional(),
}).catchall(z.json());

/**
 * @param {z.infer<typeof rawSnapshotMetadata>} fields
 * @returns {SnapshotMetadata}
 */
function snapshotMetadata (fields) {
  const { fileCount, kind, validatesGraph, ...rest } = fields;
  return {
    ...rest,
    ...(fileCount === undefined ? {} : { fileCount }),
    ...(kind === undefined ? {} : { kind }),
    ...(validatesGraph === undefined ? {} : { validatesGraph }),
  };
}

/**
 * @param {ReadonlyArray<Fact|EvidenceObservation>} facts
 * @param {z.RefinementCtx<unknown>} context
 * @returns {void}
 */
function uniqueNativeIds (facts, context) {
  /** @type {Set<string>} */
  const seen = new Set();
  for (const [index, fact] of facts.entries()) {
    if (fact.kind !== 'observation') continue;
    if (seen.has(fact.nativeId)) {
      context.addIssue({ code: 'custom', path: [index, 'nativeId'], message: `Repeated nativeId "${fact.nativeId}"` });
    }
    seen.add(fact.nativeId);
  }
}

const rawSnapshot = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  provider: z.string().min(1).transform(providerId),
  scope: z.string().min(1),
  facts: z.array(z.discriminatedUnion('kind', [declaration, observation, relation])).superRefine(uniqueNativeIds),
  diagnostics: z.array(diagnostic),
  coverage: z.array(coverage).min(1, 'Say what was read: complete, partial or unknown'),
  metadata: rawSnapshotMetadata.transform(snapshotMetadata).optional(),
}).strict();

const snapshot = rawSnapshot.transform(({ metadata, ...rest }) => ({
  ...rest,
  ...(metadata === undefined ? {} : { metadata }),
}));

/**
 * @param {unknown} value
 * @returns {Snapshot}
 */
export function parseSnapshot (value) {
  return snapshot.parse(value);
}

/**
 * @param {unknown} value
 * @returns {value is Snapshot}
 */
export function isSnapshot (value) {
  return snapshot.safeParse(value).success;
}

/**
 * @param {unknown} value
 * @returns {asserts value is Snapshot}
 */
export function assertSnapshot (value) {
  snapshot.parse(value);
}

const evidence = z.object({
  kind: z.literal('observation'),
  role: z.literal('evidence'),
  nativeId: z.string().min(1).transform(nativeId),
  about: key,
  payload: z.object({
    claim: z.literal('completes'),
    title: z.string(),
    date: z.iso.date().optional(),
    merged: z.boolean().optional(),
  }).strict(),
  at: z.union([location, z.object({ revision: z.string().regex(/^[\da-f]{7,64}$/i, 'A revision is a commit hash, so that a task can answer it') }).strict()]),
}).strict();

const contributorOutput = z.object({
  reminders: z.array(z.object({
    id: z.number(),
    title: z.string(),
    annotation: z.string().min(1).optional(),
    term: z.string(),
    condition: z.string().nullable(),
    source: z.object({ file: z.string().min(1), line: z.int().positive() }).strict(),
  }).strict()).optional(),
  coverage: z.array(coverage).optional(),
  messages: z.array(z.string()).optional(),
  observations: z.array(evidence).superRefine(uniqueNativeIds).optional(),
}).strict().refine(({ coverage: read, observations }) => observations === undefined || Boolean(read?.length), {
  message: 'Evidence needs coverage: say what was read, so that finding nothing is not taken for agreement',
  path: ['coverage'],
});

/**
 * @param {unknown} value
 * @returns {ContributorOutput}
 */
export function parseContribution (value) {
  return contributorOutput.parse(value);
}

/**
 * @param {never} value
 * @returns {never}
 */
export function assertNever (value) {
  throw new TypeError(`Unhandled discriminant: ${JSON.stringify(value)}`);
}
