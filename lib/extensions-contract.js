import { z } from 'zod';

/**
 * @typedef {import('./extensions-contract-types.d.ts').Snapshot} Snapshot
 */

export const PROTOCOL_VERSION = 1;

const sourceSpan = z.object({
  file: z.string().min(1),
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  unit: z.enum(['utf8', 'utf16', 'line']),
}).strict();

const key = z.object({
  namespace: z.string().min(1),
  id: z.string().min(1),
}).strict();

const taskPayload = z.object({
  title: z.string().optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'deferred', 'cancelled']).optional(),
  priority: z.enum(['critical', 'high', 'medium', 'low', 'backlog']).optional(),
  type: z.enum(['task', 'decision', 'doc', 'milestone']).optional(),
  labels: z.array(z.string()).optional(),
  acceptance_criteria: z.array(z.string()).optional(),
  agent: z.string().optional(),
  updated: z.string().optional(),
  description: z.string().optional(),
}).strict();

const declaration = z.object({
  kind: z.literal('declaration'),
  entity: z.enum(['task', 'epic']),
  key,
  payload: taskPayload,
  at: sourceSpan,
}).strict();

const observation = z.object({
  kind: z.literal('observation'),
  role: z.literal('checklist'),
  nativeId: z.string().min(1),
  about: key.optional(),
  payload: z.object({
    title: z.string(),
    checked: z.boolean(),
    headings: z.array(z.string()),
    links: z.array(z.string()),
    issueRefs: z.array(z.string()),
  }).strict(),
  at: sourceSpan,
}).strict();

const relation = z.discriminatedUnion('relation', [
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('depends-on'),
    from: key,
    to: key,
    at: sourceSpan,
  }).strict(),
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('contains'),
    from: key,
    to: key,
    at: sourceSpan,
  }).strict(),
  z.object({
    kind: z.literal('relation'),
    relation: z.literal('links-to'),
    fromScope: z.string().min(1),
    toScope: z.string().min(1),
    at: sourceSpan,
  }).strict(),
]);

const diagnostic = z.object({
  severity: z.enum(['error', 'warning', 'notice']),
  code: z.string().min(1),
  message: z.string().min(1),
  at: sourceSpan.optional(),
}).strict();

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

const snapshot = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  provider: z.string().min(1),
  scope: z.string().min(1),
  facts: z.array(z.discriminatedUnion('kind', [declaration, observation, relation])),
  diagnostics: z.array(diagnostic),
  coverage: z.array(coverage),
  metadata: z.unknown().optional(),
}).strict();

/**
 * @param {unknown} value
 * @returns {Snapshot}
 */
export function parseSnapshot (value) {
  return /** @type {Snapshot} */ (snapshot.parse(value));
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

/**
 * @param {never} value
 * @returns {never}
 */
export function assertNever (value) {
  throw new TypeError(`Unhandled discriminant: ${JSON.stringify(value)}`);
}
