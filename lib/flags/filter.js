/**
 * Status-filter flags.
 *
 * The group owns BOTH halves — the declaration and its meaning — so the two cannot
 * drift apart. `validateFilterFlags` is pure: no filesystem, no printing, no process.
 * It is therefore unit-testable without spawning anything, which is the entire point
 * of lifting it out of `run()`.
 */

import { STATUSES } from '../schema-vocabulary.js';
import { isStatus } from '../schema.js';
import { InputError } from '../utils/errors.js';

/**
 * @import { AnyFlags, TypedFlags } from 'peowly'
 * @import { Status } from '../schema.js'
 */

export const filterFlags = /** @satisfies {AnyFlags} */ ({
  filter: {
    description: `Match checklist boxes (pending, completed) and graph tasks (${STATUSES.join(', ')})`,
    type: 'string',
  },
});

/**
 * @typedef FilterFlags
 * @property {Status|undefined} filter
 */

/**
 * @param {TypedFlags<typeof filterFlags>} flags
 * @returns {FilterFlags}
 * @throws {InputError} when the status is not one this store can hold
 */
export function validateFilterFlags ({ filter }) {
  // Absent is not invalid — `--filter` is optional, and its absence selects the
  // partition view rather than the list view. Only a PRESENT-and-wrong value is an error.
  if (filter === undefined) return { filter: undefined };

  // `isStatus`, not `VALID_STATUSES.has()`. A `Set<Status>` refuses a `string` argument
  // outright, so this check used to cast through `any` — an `any`, at the exact
  // validation boundary the Set existed to guard. The guard narrows instead.
  if (!isStatus(filter)) {
    // NAME WHAT WAS REJECTED, matching `--days`'s `(got ...)` idiom one file over. Listing the
    // alternatives says what is allowed; it does not say what the tool actually received, so a
    // refusal that omits the value cannot be told apart from one that quietly dropped it. That
    // is the same distinction the MISTAKES table now asserts for every user error — and its
    // absence is how an unknown top-level flag came to be filed as "not a mistake" at all.
    throw new InputError(`--filter must be one of: ${STATUSES.join(', ')} (got ${JSON.stringify(filter)})`, undefined, 'EUSAGE');
  }

  return { filter };
}
