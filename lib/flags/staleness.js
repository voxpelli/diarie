/**
 * Staleness flags — the in-progress claim that nobody has touched.
 *
 * Deliberately in_progress-scoped: a pending task that has sat for a year is a
 * backlog, not a problem. A CLAIMED task that has sat for a month is an abandoned
 * claim.
 *
 * `validateStaleFlags` is pure, and it is the reason this group exists: `--days` is
 * a *string* on the wire and a *number* in the work, and the coercion between them
 * is the kind that fails silently (see below).
 */

import { wholeDays } from '../updated.js';
import { InputError } from '../utils/errors.js';

/**
 * @import { AnyFlags, TypedFlags } from 'peowly'
 */

export const staleFlags = /** @satisfies {AnyFlags} */ ({
  days: {
    description: 'Age limit in whole days since an in-progress task was updated',
    type: 'string',
    'default': '30',
  },
  stale: {
    description: 'List stale claims and claims without usable dates',
    type: 'boolean',
    'default': false,
  },
});

/**
 * @typedef StaleFlags
 * @property {number} days A non-negative integer.
 * @property {boolean} stale
 */

/**
 * @param {TypedFlags<typeof staleFlags>} flags
 * @returns {StaleFlags}
 * @throws {InputError} when --days is not a non-negative number
 */
export function validateStaleFlags ({ days: rawDays, stale }) {
  const days = rawDays.trim() ? wholeDays(Number(rawDays)) : undefined;

  // Loudly, not as a silent NaN. `--days abc` producing a cutoff of NaN would make
  // every comparison false and report zero stale tasks — a confident wrong answer,
  // which is this project's signature failure and the reason the coercion is tested.
  if (days === undefined) {
    throw new InputError(`--days must be a non-negative number (got ${JSON.stringify(rawDays)})`, undefined, 'EUSAGE');
  }

  return { days, stale };
}
