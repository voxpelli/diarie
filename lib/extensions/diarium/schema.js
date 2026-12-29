import { extendedGuardedArrayIncludes } from '../../utils/type-utils.js';

/** @import { Priority, Status, TaskType } from '../../schema.js' */

export * from '../../schema.js';

/**
 * A task as represented by the YAML store before it is converted to core task semantics.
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

export const DIARIUM_NAME = 'diarium';

export const TRACKER_DIRS = /** @type {const} */ (['diarium', '.diarium']);

/** @typedef {(typeof TRACKER_DIRS)[number]} TrackerDir */

export const LEGACY_TRACKER_DIRS = /** @type {const} */ (['.diarie']);

/** @typedef {(typeof LEGACY_TRACKER_DIRS)[number]} LegacyTrackerDir */

export const TRACKER_LABEL = `${TRACKER_DIRS[0]}/ (dotted or not)`;

export const TASKS_DIR = 'tasks';
export const STORE_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
/** Where `migrate` keeps the original export. Nothing reads it back. */
export const ARCHIVE_DIR = '_archive';
export const INIT_LOCK = '.diarium-init-lock';

export const RECORD_DIRS = /** @type {const} */ ({
  decision: 'decisions',
  doc: 'docs',
});

/** @typedef {keyof typeof RECORD_DIRS} RecordType */

/**
 * @param {boolean} [dotted]
 * @returns {TrackerDir}
 */
export const defaultTrackerDir = (dotted) =>
  dotted ? TRACKER_DIRS[1] : TRACKER_DIRS[0];

/**
 * @param {unknown} value
 * @returns {value is TrackerDir}
 */
const isTrackerDir = value =>
  extendedGuardedArrayIncludes(TRACKER_DIRS, value);

/**
 * @param {unknown} value
 * @returns {value is TrackerDir | LegacyTrackerDir}
 */
export const isAnyStoreDir = value =>
  isTrackerDir(value) || extendedGuardedArrayIncludes(LEGACY_TRACKER_DIRS, value);
