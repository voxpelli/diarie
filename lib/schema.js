/**
 * Shared task vocabulary. The runtime sets and the public types derive from
 * the same tuples in `schema-vocabulary.js`. See `ready.js` for the graph
 * rules and `extensions/diarium/README.md` for the on-disk representation.
 *
 * A task has one type. Labels can describe a task as a bug, feature, chore,
 * story or spike. The `epic` label keeps a container out of the ready list
 * even when it has no children. The parent relationship is independent.
 * A record or milestone can be an explicit prerequisite.
 */

import { FrozenSet, guardedArrayIncludes } from '@voxpelli/typed-utils';
import { globalId } from './schema-ids.js';
import { PRIORITIES, STATUSES, TASK_TYPES } from './schema-vocabulary.js';

/**
 * The graph's display ID. Diarium uses `nsId` for id, parent and deps.
 * Its constructor in `schema-ids.js` checks the namespace/id shape.
 * The protocol constructor in `extensions-projection-ids.js` checks the
 * structured components before joining them.
 * Leaving the parent bare once made every child invisible to its parent.
 * A template literal type could also catch an unqualified string. The
 * brand additionally makes callers choose a checked constructor.
 *
 * Keep the original FactKey when comparing identities across extensions.
 * Distinct structured keys can have the same display ID.
 *
 * @typedef {string & { readonly __globalId: unique symbol }} GlobalId
 */

/**
 * Input row before validation and qualification. For instance, an import
 * can carry a missing title through to validation. A valid row requires
 * every key in REQUIRED_FIELDS. Use loaded tasks for readiness.
 *
 * @typedef TaskRow
 * @property {string} id
 * @property {string} [title]
 * @property {Status} status
 * @property {Priority} [priority]
 * @property {TaskType} [type]
 * @property {string[]} [deps]
 * @property {string} [parent]
 * @property {string[]} [labels]
 * @property {string[]} [acceptance_criteria]
 * @property {string} [agent]
 * @property {string} [updated]
 * @property {string[]} [answered]
 * @property {string} [description]
 */

/** A commit or an address, and then why the task is still open. What `reconcile` prints is no reason yet. */
export const ANSWER_RE = /^(?:[\da-f]{7,64}|https?:\/\/\S+)\s+(?!<what is left>)\S/i;

/** @typedef {(typeof PRIORITIES)[number]} Priority */
/** @typedef {(typeof STATUSES)[number]} Status */
/** @typedef {(typeof TASK_TYPES)[number]} TaskType */

/** @type {ReadonlySet<Priority>} */
export const VALID_PRIORITIES = Object.freeze(new FrozenSet(PRIORITIES));
/** @type {ReadonlySet<Status>} */
export const VALID_STATUSES = Object.freeze(new FrozenSet(STATUSES));
/** @type {ReadonlySet<TaskType>} */
export const VALID_TYPES = Object.freeze(new FrozenSet(TASK_TYPES));

/** Priority sort order for the ready queue (lower = more urgent). */
export const PRIORITY_RANK = Object.freeze(/** @satisfies {Record<Priority, number>} */(/** @type {const} */ ({
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  backlog: 4,
})));

/** Allowed shape of a task `id` (letters/digits then word chars, `.`, `-`). */
export const ID_RE = /^[A-Z0-9][\w.-]*$/i;

/** Always-required fields on every task entry. */
export const REQUIRED_FIELDS = Object.freeze(/** @satisfies {(keyof TaskRow)[]} */ (/** @type {const} */ ([
  'id',
  'title',
  'status',
  'type',
])));

/**
 * Fields whose value must be a plain string, checked by TYPE rather than presence.
 *
 * `REQUIRED_FIELDS` above is a PRESENCE check, so `title: 42` satisfies it — the row is neither
 * nil nor empty. These are the fields the loader will otherwise drop for being the wrong shape,
 * so `validate` has to be able to say so too.
 *
 * `@satisfies {(keyof TaskRow)[]}` for the same reason the list above carries it, and it is not
 * decoration: this list drives a `for…of` that reads `t[field]`, so a typo (`'descripton'`) would
 * compile clean, lint clean, and check nothing — a guard whose failure mode is silence, which is
 * the exact anti-pattern the loader's four `else reject(...)` calls were added to close. The cast
 * makes the typo TS2820 instead — measured by planting `'descripton'` and reading what `tsc`
 * actually says, which is better than TS2322: 2820 is the "did you mean" arm, so the compiler
 * names the correction rather than only the mismatch.
 */
export const STRING_FIELDS = Object.freeze(/** @satisfies {(keyof TaskRow)[]} */ (/** @type {const} */ ([
  'title',
  'agent',
  'description',
])));

/**
 * THE machine-readable error vocabulary — every `code` an exit-1 `InputError` may carry.
 *
 * It lives in the schema for the same reason the status and type vocabularies do: this is a
 * contract a consumer BRANCHES on, so it needs one authority, not a string typed by hand at
 * each throw site. `'ETWOSTOREZ'` used to compile clean.
 *
 *   ENOSTORE    no store here — the most important one, and the reason this package exists
 *   EUSAGE      you typed it wrong: a bad command name, a bad flag or value ON A NAMED COMMAND,
 *               a FLAG STANDING WHERE A COMMAND BELONGS (`diarie --json ready` — the command is
 *               unroutable there, so it is a mistake, not orientation), or a retired env var
 *               still set. ONLY a genuinely bare `diarie`, or an explicit `--help`/`--version`,
 *               escapes this and exits 0 with help.
 *   EEXIST      `init`/`migrate` refusing to touch a store that is already there
 *   ETWOSTORES  both forms of the store pair present — refusing to guess between them
 *   ELEGACY     `init` or `migrate` refusing a current store beside a retired one
 *   ELOSSY      `migrate` refusing to discard export data the store cannot hold
 *   EPLUGINSTORE  the walk-up landed inside an installed plugin's OWN store, and we refuse to
 *               serve someone else's backlog as yours
 *   ECONFIG     project/extension configuration or dependency resolution failed
 *   EUNTRUSTED  the project's own config names code that only the project has, and Diarie is not
 *               installed there, so nobody but the project has asked for it to run
 *   ENOSOURCE   a file or the data of an extension is missing
 *   EREAD       what an extension reads is there but could not be read
 *   EWRITE      an operation could not write the store
 *   EINTERNAL   an unexpected command failure, with diagnostic details on stderr
 *
 * Each code needs a real CLI case in test/cli.spec.js. The exit-code
 * lists in the README, brand pages and design tokens are checked against
 * this vocabulary in test/docs.spec.js. Update AGENTS.md as needed.
 *
 * Exit code 2 is deliberately absent: that is `ResultError` ("it ran, the answer is no"), which
 * carries no `code` because the command has already said its piece on stdout.
 */
export const VALID_ERROR_CODES = Object.freeze(/** @type {const} */ ([
  'ENOSTORE', 'EUSAGE', 'EEXIST', 'ETWOSTORES', 'ELEGACY', 'ELOSSY', 'EPLUGINSTORE',
  'ECONFIG', 'EUNTRUSTED', 'ENOSOURCE', 'EREAD', 'EWRITE', 'EINTERNAL',
]));

/** @typedef {(typeof VALID_ERROR_CODES)[number]} ErrorCode */

/**
 * Types whose completion should carry stated acceptance criteria (the
 * test-ratchet). A completed item of one of these with an empty
 * `acceptance_criteria` warns — "state done-ness before marking done".
 * Under the 4-type model only `task` carries work, so only `task` ratchets;
 * label-conditional refinements (e.g. `spike` → findings) are a future
 * ADVISORY layer, never hard errors.
 */
export const IS_RATCHETING_TYPE = Object.freeze(/** @satisfies {Record<TaskType, boolean>} */(/** @type {const} */ ({
  decision: false,
  doc: false,
  milestone: false,
  task: true,
})));

/**
 * Nullish check (a missing YAML key → `undefined`; an explicit `key: null` → `null`).
 *
 * @param {unknown} v
 * @returns {v is (undefined | null)}
 */
export const isNil = (v) => v === undefined || v === null;

/**
 * Globalize a reference to a task: a bare id takes its file's slug (`slug/id`); an
 * id that already carries a slug passes through. Idempotent, so it is always safe
 * to apply again.
 *
 * THE ONE PLACE THIS RULE LIVES. It used to exist twice — the loader had it as `nsId`,
 * `validate.js` had a behaviourally identical private `glob` — and the copies drifted:
 * and applied it to `id` and `deps` but not to `parent`, so `loadTasks` handed out
 * a half-globalized task whose `parent` (`T-0`) could never match any `id` (`slug/T-0`).
 * `validate.js` was spared only because its copy WAS applied to `parent`.
 *
 * Nothing was broken by this at the time — no reader consumed `parent`. It was a trap
 * laid for the next one. When the container rule arrived — the rule that stops an epic
 * being offered as ready work — indexing children by parent would have matched nothing,
 * excluded no epic, changed no behaviour, and passed a green suite. A latent bug that
 * only fires when someone finally trusts the data is worse than a loud one, because it
 * fires as a silent success.
 *
 * Two implementations of one id rule is what let one of them be incomplete. Keep it here,
 * keep it single, and import it.
 *
 * @param {unknown} ref   a task id or reference, bare or already `slug/id`
 * @param {string} slug   the slug of the file the reference was written in
 * @returns {GlobalId}
 */
export const nsId = (ref, slug) => globalId(
  String(ref).includes('/') ? String(ref) : `${slug}/${ref}`
);

/**
 * Use the tuple to narrow unknown input. ReadonlySet.has requires its
 * argument to be a valid status already and returns only a boolean.
 *
 * @param {unknown} v
 * @returns {v is Status}
 */
export const isStatus = (v) => guardedArrayIncludes(STATUSES, v);

/**
 * @param {unknown} v
 * @returns {v is TaskType}
 */
export const isTaskType = (v) => guardedArrayIncludes(TASK_TYPES, v);

/**
 * @param {unknown} v
 * @returns {v is Priority}
 */
export const isPriority = (v) => guardedArrayIncludes(PRIORITIES, v);
