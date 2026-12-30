import { z } from 'zod';

const updated = z.union([
  z.iso.date(),
  z.iso.datetime({ offset: true, precision: -1 }),
  z.iso.datetime({ offset: true }),
]);

/**
 * Date.parse alone rolls 31 February into March and reads a timestamp
 * without an offset in the current machine's time zone.
 *
 * @param {unknown} value
 * @returns {number} UTC milliseconds, or NaN for an invalid update.
 */
export function updatedTime (value) {
  const result = updated.safeParse(value);
  return result.success ? Date.parse(result.data) : Number.NaN;
}
