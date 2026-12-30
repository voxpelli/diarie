/**
 * load-tasks.js — reading the flat-YAML task store into typed rows.
 *
 * This module takes a RESOLVED root. Finding the store — and being the only place that can say
 * it failed to — is `store/root.js`, which is where a store-not-found throw belongs. (The
 * charter below sat here while this file was a monolith and still reads as though it owned
 * that job; relocating it properly is its own change, but the claim is corrected here so the
 * file does not advertise a contract it cannot keep.)
 *
 * ## Why a missing store is an ERROR
 *
 * The tracker's first reader (a loose script, long since replaced by this package)
 * resolved its root from `import.meta.url` — its own location on disk — and, when it
 * found nothing there, printed an empty backlog and exited 0:
 *
 *     $ TASKS_ROOT=/tmp/empty <the-old-reader> --format json
 *     no store found under /tmp/empty …                      <- stderr
 *     { "ready": [], "blocked": [], "needsAttention": [] }   <- stdout
 *     $ echo $?
 *     0
 *
 * stdout carried a well-formed, entirely fictional "you have no work", and the
 * only signal that the tool was lost went to stderr — which ten call sites pipe
 * to /dev/null. An ABSENT store and an EMPTY store were indistinguishable to
 * every consumer.
 *
 * So: **only "I was told to look and found nothing" is an error.** An empty
 * backlog is a legitimate answer; a missing store is a question we cannot answer.
 *
 *   store root not found  -> ENOSTORE, non-zero exit
 *   a store but no tasks/      -> valid empty backlog, exit 0
 *   tasks/ but no tasks-*.yml  -> valid empty backlog, exit 0
 *   tasks-*.yml with `tasks: []` -> valid empty backlog, exit 0
 *
 * This is also what makes the tracker safe to package: once the code lives in
 * `node_modules/diarie/lib/`, an `import.meta.url`-relative root would point at
 * the package's own directory. Under the old contract that bug was invisible
 * (empty store, exit 0, checks green). Under this one it is a hard failure on
 * the first run.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import yaml from 'js-yaml';
import {
  isObject, isStringArray, isType, typesafeIsArray,
} from '@voxpelli/typed-utils';

import { renderRejected } from '../../../format.js';
import { isUsableId, isUsableRef } from '../../../ids.js';
import { unknownTaskFields } from '../../../task-fields.js';
import { ignoredTaskFilesMessage, listTaskFiles } from './list-task-files.js';
import { slugOf } from './utils.js';
import { yamlError } from './yaml-error.js';
import {
  ID_RE, isNil, isPriority, isStatus, isTaskType, nsId,
} from '../schema.js';

/** @import { YamlPoint } from './yaml-error.js' */
/** @import { GlobalId, Priority, Status, TaskType } from '../schema.js' */

/**
 * A task AS LOADED — the post-load, pre-validation shape. Deliberately not "a task the
 * validator has blessed": nothing in this package produces one of those, and pretending
 * otherwise would be the more comfortable lie.
 *
 * So `title` and `type` are optional here even though `REQUIRED_FIELDS` calls them
 * required — because the store must be able to REPRESENT a store that is wrong. That is
 * `validate`'s job to report, and every reader's job to survive. It is also exactly why
 * `computeReady` defends itself with `if (task.type !== 'task') continue` rather than
 * assuming.
 *
 * `deps` is NOT optional: the loader guarantees it (see `safeDeps`).
 *
 * The three id-bearing fields are `GlobalId`, so they cannot be populated with a string
 * that has not been through `nsId`. That is the compile-time half of the fix for the
 * half-globalized `parent` — see schema.js's `GlobalId`. The runtime half is `ids.js`:
 * `nsId` mints from anything, so the value has to be judged BEFORE it is minted from.
 *
 * @typedef Task
 * @property {GlobalId} id   globally-unique, namespaced `slug/id`
 * @property {string} [title]
 * @property {Status} [status]  OPTIONAL, on the same rule as `title`/`priority`/`type` either
 *   side of it: the loader must be able to REPRESENT a row that is wrong. Undefined means the
 *   row has no usable status, and `computeReady` answers that with `needsAttention` rather
 *   than by dropping it.
 * @property {Priority} [priority]
 * @property {TaskType} [type]
 * @property {GlobalId[]} deps  resolvable ids in the same namespace
 * @property {GlobalId} [parent]
 * @property {string[]} [labels]
 * @property {string[]} [acceptance_criteria]
 * @property {string} [agent]
 * @property {string} [updated]   ISO date
 * @property {string[]} [answered]
 * @property {string} [description]
 */

/**
 * A task as returned by loadTasks — a Task plus loader-only provenance. The
 * provenance fields are internal and stripped before any JSON output.
 *
 * @typedef {Task & { _slug?: string, _file?: string }} LoadedTask
 */

/**
 * Drop the loader-only provenance fields (`_slug`, `_file`) before output.
 *
 * Lives here, in the module that ADDS them — a leak is otherwise inevitable, and it
 * happened: the first cut of `diarie ready --json` emitted `_slug`/`_file` into
 * every consumer's parsed output because the stripping lived in the old reader's
 * private scope and the new command simply forgot. The thing that creates a mess
 * should own cleaning it up.
 *
 * @param {LoadedTask} t
 * @returns {Task}
 */
export const loadedTaskToTask = ({ _file, _slug, ...task }) => task;

/**
 * Build the "this field was rejected" reporter for one task.
 *
 * A guard that DROPS a value and a guard that REPORTS it are different guards, and treating
 * them as one is how the loader's own type-safety produced three silent bugs at once.
 *
 * @param {(msg: string) => void} warn
 * @param {string} file
 * @param {string} id
 * @returns {(field: string, value: unknown, consequence: string) => void}
 */
const rejecter = (warn, file, id) => (field, value, consequence) => {
  warn(`${file}: task ${id}: invalid ${field} ${renderRejected(value)} — ${consequence} (run \`diarie validate\`)`);
};

/**
 * @typedef {{file:string, name:string, tasks:unknown}|{file:string, error:string, point?:YamlPoint}} TaskFile
 * @typedef {{tasksDir:string, ignored:string[], files:TaskFile[]}} TaskFiles
 */

/**
 * Read each task file once per snapshot. Validation needs the original fields, including
 * the rows and values the loader cannot put on a task.
 *
 * @param {string} root
 * @param {AbortSignal} [signal]
 * @returns {Promise<TaskFiles>}
 */
export async function readTaskFiles (root, signal) {
  signal?.throwIfAborted();
  const { ignored, names, tasksDir } = await listTaskFiles(root);
  signal?.throwIfAborted();
  /** @type {TaskFile[]} */
  const files = [];
  for (const file of names) {
    /** @type {unknown} */
    let doc;
    try {
      const content = await readFile(join(tasksDir, file), { encoding: 'utf8', signal });
      signal?.throwIfAborted();
      doc = yaml.load(content);
    } catch (err) {
      signal?.throwIfAborted();
      const { point, reason } = yamlError(err);
      files.push({ file, error: reason, ...(point && { point }) });
      continue;
    }
    files.push({ file, name: slugOf(file), tasks: isObject(doc) ? doc['tasks'] : undefined });
  }
  return { tasksDir, ignored, files };
}

/**
 * @param {TaskFile[]} files
 * @param {(msg: string) => void} warn
 * @param {(file: string) => void} skip
 * @returns {Generator<{ file: string, raw: unknown, slug: string }, void, unknown>}
 */
function * loadRawTasks (files, warn, skip) {
  for (const entry of files) {
    const { file } = entry;
    // AN UNPARSEABLE FILE MUST NOT DELETE THE STORE. `yaml.load` throws on malformed YAML, and this
    // call had no guard — so ONE bad file (a stray unterminated quote) blew the whole read up, landed
    // in cli.js's "genuinely unexpected: a bug, not a user mistake" branch, and exited 1 with a stack
    // trace. Every OTHER file's rows went with it, including live in-progress claims in files that
    // were perfectly fine.
    //
    // And exit 1 is a code an automated caller reads as "no store here" and blanks its payload for —
    // so a consuming tool's session-start hook silently forgot a live in-progress claim, on the very
    // path this was all supposed to fix. The founding defect, through a fourth door.
    //
    // Warn-and-skip instead. That routes a bad file into the SAME machinery a bad row already uses:
    // it becomes a loader warning → `unsound` → `--strict` exits 2 → the session prime announces it.
    // `validate` remains the authority that rejects (it already reports `invalid YAML` and exits 2);
    // the reader's job is to be honest and keep going. Represent the malformed input; never delete it.
    if ('error' in entry) {
      const position = entry.point ? ` (${entry.point.line}:${entry.point.column})` : '';
      warn(`${file}: invalid YAML — the whole file is skipped, so any rows in it are MISSING from every count (run \`diarie validate\`): ${entry.error}${position}`);
      skip(file);
      continue;
    }

    const { name: slug, tasks: list } = entry;
    if (!typesafeIsArray(list)) {
      // A MISSING list is reported too. `task:` for `tasks:`, or a bare top-level list, is one slip
      // from correct, and it used to answer `total 0` for a file full of rows.
      warn(`${file}: ${isNil(list) ? 'has no "tasks" list' : '"tasks" is not a list'} — the whole file is skipped, so any rows in it are MISSING from every count (run \`diarie validate\`)`);
      skip(file);
      continue;
    }

    for (const raw of list) {
      yield { file, raw, slug };
    }
  }
}

/**
 * The `deps` list — the array wholesale, then every element on its own.
 *
 * PER ELEMENT, where `labels` and `acceptance_criteria` reject their whole list. The asymmetry
 * is deliberate: those are attributes, and a half-read set of labels is a worse answer than
 * none, but a dep is an EDGE and each one stands alone — dropping the good edges because a
 * sibling is malformed would blind the ready computation to real blockers. `bd-map.js` already
 * rejects bd's dependency edges one at a time, for the same reason.
 *
 * A non-array `deps:` is still wholesale, because there are no elements to salvage.
 *
 * @param {unknown} rawDeps
 * @param {string} slug
 * @param {(field: string, value: unknown, consequence: string) => void} reject
 * @returns {GlobalId[]}
 */
function safeDeps (rawDeps, slug, reject) {
  if (isNil(rawDeps)) return [];

  if (!typesafeIsArray(rawDeps)) {
    reject('deps', rawDeps, 'treating as empty');
    return [];
  }

  /** @type {GlobalId[]} */
  const deps = [];

  for (const dep of rawDeps) {
    if (isUsableRef(dep)) deps.push(nsId(dep, slug));
    else reject('deps', dep, 'this dependency is DROPPED — the row can be offered as READY while a real blocker is still open, and the `(missing)` line that would have named the broken edge is gone from `ready --json` with it');
  }

  return deps;
}

/**
 * @param {GlobalId} id
 * @param {string} slug
 * @param {Record<string, unknown>} raw
 * @param {(field: string, value: unknown, consequence: string) => void} reject
 * @returns {Task}
 */
function createTaskFromRawData (id, slug, raw, reject) {
  const rawStatus = raw['status'];

  if (!isStatus(rawStatus)) {
    reject('status', rawStatus, 'it will not appear in ready or blocked, and joins no tally — the row is surfaced as needing attention instead');
  }

  /** @type {Task} */
  const task = {
    id,
    deps: safeDeps(raw['deps'], slug, reject),
  };

  // OMITTED WHEN IT IS NOT A STATUS, exactly like every other field here. The row survives —
  // a store may hold `status: bogus` and this loader must REPRESENT it rather than refuse the
  // file — but `undefined` is the honest carrier for "there was no usable answer", and
  // `computeReady` surfaces such a row in `needsAttention` rather than dropping it.
  //
  // A SENTINEL IS THE WRONG FIX HERE, and it is the tempting one. Inside `Status` it poisons
  // the vocabulary every consumer switches on: `byStatus` grows a column no store can contain
  // and `--filter invalid` becomes answerable. Outside it, every downstream `isStatus` drops
  // the row and it vanishes from `total` — the disappearance this file exists to have ended.
  if (isStatus(rawStatus)) task.status = rawStatus;

  // THE ONE FIELD HERE THAT LAUNDERED RATHER THAN DROPPED. Its siblings below discard a value
  // of the wrong shape; this one accepted EVERY non-nil value and passed it through `nsId`,
  // minting a `GlobalId` out of whatever was written. An unquoted `parent: 42` is a YAML
  // number, and `backlog/42` is a name another row may already answer to — so the typo did not
  // lose an edge, it FABRICATED one, and made an untouched row the container of a child it
  // never had.
  if (isUsableRef(raw['parent'])) task.parent = nsId(raw['parent'], slug);
  else if (!isNil(raw['parent'])) reject('parent', raw['parent'], 'the row is treated as having NO parent, so its container is no longer blocked by it and can be offered as ready work while this row is still open');

  // THE FOUR BELOW WERE THE `diarie-rdr` BUG: each was a bare `if` with no `else`, so a
  // non-string value was dropped in total silence — by the reader, in the package whose
  // founding law is that a guard which DROPS a value must also REPORT it, naming the
  // consequence. Their six siblings above and below did report. These four did not, and
  // `ready --strict` was built on top of the hole: `unsound` is computed from
  // `warnings.length`, so the one flag that promises "this store is trustworthy" was
  // answering 0 precisely because the drop was quiet.
  //
  // An ABSENT field is not a REJECTED one — hence `!isNil`, matching every sibling guard.
  if (isType(raw['title'], 'string')) task.title = raw['title'];
  else if (!isNil(raw['title'])) reject('title', raw['title'], 'the row is listed with an EMPTY title — an id and a priority, and nothing a human can recognise it by');

  if (isPriority(raw['priority'])) task.priority = raw['priority'];
  else if (!isNil(raw['priority'])) reject('priority', raw['priority'], 'it will be treated as `medium`');

  if (isTaskType(raw['type'])) task.type = raw['type'];
  else if (!isNil(raw['type'])) reject('type', raw['type'], 'it will appear in NO partition and no tally');

  if (isStringArray(raw['labels'])) task.labels = raw['labels'];
  else if (!isNil(raw['labels'])) reject('labels', raw['labels'], 'ALL labels are dropped, including `epic` — a container could be offered as ready work');

  if (isStringArray(raw['acceptance_criteria'])) task.acceptance_criteria = raw['acceptance_criteria'];
  else if (!isNil(raw['acceptance_criteria'])) reject('acceptance_criteria', raw['acceptance_criteria'], 'it is dropped');

  if (isType(raw['agent'], 'string')) task.agent = raw['agent'];
  else if (!isNil(raw['agent'])) reject('agent', raw['agent'], 'the agent is omitted and the task may look unclaimed. Check ownership before starting work');

  if (isType(raw['updated'], 'string')) task.updated = raw['updated'];
  else if (!isNil(raw['updated'])) reject('updated', raw['updated'], 'staleness never fires for this row — `stats` reports it as fresh, and can answer `stale 0` for a store that does have abandoned claims');

  if (isStringArray(raw['answered'])) task.answered = raw['answered'];
  else if (!isNil(raw['answered'])) reject('answered', raw['answered'], 'the answers are dropped, so `ready` and `reconcile` raise the claims again');

  if (isType(raw['description'], 'string')) task.description = raw['description'];
  else if (!isNil(raw['description'])) reject('description', raw['description'], 'the body is dropped — `ready --json` serves the row with no `description` at all');

  return task;
}

/**
 * Load and globalize every task under a resolved root. Bare dep ids are
 * namespaced to their file's slug; `slug/id` deps pass through.
 *
 * RETURNS AN ARRAY, AND MUST KEEP DOING SO. This is a published export, and it was
 * briefly an `async function *` — which broke two things at once:
 *
 * 1. Every existing consumer. `await loadTasks(root)` yields the generator OBJECT, not
 *    the tasks, and `await` raises nothing because an AsyncGenerator is not a thenable.
 *    A typed consumer at least gets TS2339 on `.length`; an UNTYPED one — and diarie is
 *    a JS library that must assume consumers who never run `tsc` — gets
 *    `if (tasks.length)` reading `undefined`, i.e. **an empty backlog reported for a full
 *    store, at exit 0.** The founding defect, in the public API, via the most ordinary
 *    consumer line there is.
 * 2. `ENOSTORE`. Calling a generator does not run its body, so `listTaskFiles`'s throw
 *    was deferred to the first `next()`. Verified: `loadTasks('/not/a/store')` returned
 *    without throwing, and only iteration surfaced the error. A consumer that obtains the
 *    iterator and returns early would never learn there is no store — the exact coupling
 *    list-task-files.js:14-22 argues must not exist.
 *
 * Streaming buys nothing here regardless: computeReady builds `byId` and `childrenByParent`
 * as COMPLETE indices before any verdict is computable, because a task's readiness depends
 * on deps that may live in a later file. There is no consumer for which the first element
 * is useful before the last.
 *
 * @param {string} root
 * @param {(msg: string) => void} [warn]
 * @param {(file: string) => void} [skip] told about each task file whose rows could not be read
 * @returns {Promise<LoadedTask[]>}
 */
export async function loadTasks (root, warn = () => {}, skip = () => {}) {
  return tasksFromFiles(await readTaskFiles(root), warn, skip);
}

/**
 * @param {TaskFiles} source
 * @param {(msg: string) => void} warn
 * @param {(file: string) => void} skip
 * @param {{ validated?: boolean }} [options]
 * @returns {LoadedTask[]}
 */
function tasksFromFiles ({ files, ignored }, warn, skip, { validated = false } = {}) {
  // `ignored` USED TO BE DROPPED ON THIS LINE, and that was the founding defect reachable by a
  // rename typo. A store whose `tasks/` held only `tasks_typo.yml` — one keystroke from correct,
  // with real pending rows in it — answered `ready --json` with `{"ready": []}` at exit 0, `stats`
  // with `total 0`, and `ready --strict` ALSO at exit 0: the flag that exists to certify the answer
  // certifying a fabricated one. Nothing was printed on either stream.
  //
  // Ten lines below, an UNPARSEABLE file already warned that its rows "are MISSING from every
  // count". The two cases cost the reader identical rows; only the spelling of the filename
  // differs. One loud and one silent had no defence.
  //
  // This flows into `warnings` → `unsound` → `--strict` exits 2, which is what the decision to
  // fail on a dropped file bought. `validate` deliberately keeps exiting 0 for the same store: its
  // exit 2 means "the store's CONTENT is invalid", and it cannot lint a file it must not read.
  // The snapshot reports this once as omitted input, for both hooks.
  if (!validated && ignored.length) warn(ignoredTaskFilesMessage(ignored));

  /** @type {LoadedTask[]} */
  const tasks = [];

  // The reader visits a file once. Several dropped rows in it still leave one gap.
  /** @type {string|undefined} */
  let lastSkipped;
  /** @param {string} file */
  function skipRow (file) {
    if (lastSkipped !== file) skip(file);
    lastSkipped = file;
  }

  for (const { file, raw, slug } of loadRawTasks(files, warn, skip)) {
    if (!isObject(raw) || isNil(raw['id'])) {
      warn(`${file}: a task entry has no id — skipping it (run \`diarie validate\`)`);
      skipRow(file);
      continue;
    }

    // SKIPPED, WHERE A BAD `status` OR `type` IS KEPT — and the difference is not severity, it
    // is that `id` is the KEY. An attribute may honestly be `undefined`, which is what the
    // status comment below argues and why it refuses a sentinel; a key may not. The only key
    // available for a row whose id is unusable is `String(raw['id'])`, which is exactly the
    // laundering this guard exists to remove — so "keep it" cannot be implemented without
    // re-introducing the defect. There is no honest carrier for a missing key.
    //
    // "Represent the malformed input; never delete it" (above) is satisfied here the same way
    // it is for an unparseable FILE: by the warning — which becomes `unsound`, and exits 2
    // under `--strict` — and not by inventing a name for the payload.
    if (!isUsableId(raw['id'])) {
      warn(`${file}: a task entry has an unusable id ${renderRejected(raw['id'])} — an id must be a string matching ${ID_RE.source}, so the row is SKIPPED and is MISSING from every count and every partition (run \`diarie validate\`)`);
      skipRow(file);
      continue;
    }

    const id = nsId(raw['id'], slug);
    // A project snapshot reports these as validation errors. The standalone
    // loaders have only their warning channel.
    if (!validated) {
      for (const problem of unknownTaskFields(raw)) warn(`${file}: task ${id}: ${problem}`);
    }

    tasks.push({
      ...createTaskFromRawData(id, slug, raw, rejecter(warn, file, id)),
      _slug: slug,
      _file: file,
    });
  }

  return tasks;
}

/**
 * @param {string} root
 * @returns {Promise<{ tasks: LoadedTask[], warnings: string[], skipped: string[] }>}
 */
export async function loadTasksWithWarnings (root) {
  return tasksWithWarnings(await readTaskFiles(root));
}

/**
 * @param {TaskFiles} source
 * @param {{ validated?: boolean }} [options]
 * @returns {{ tasks: LoadedTask[], warnings: string[], skipped: string[] }}
 */
export function tasksWithWarnings (source, options) {
  /** @type {string[]} */
  const warnings = [];

  /** @type {string[]} */
  const skipped = [];

  const tasks = tasksFromFiles(source, m => warnings.push(m), file => skipped.push(file), options);

  return { tasks, warnings, skipped };
}
