/**
 * Shapes Diarie checks for its own sake. They are not part of `diarie/extensions`, since an extension
 * author has the types and never needs to parse these.
 */

import { z } from 'zod';

/** @import { HowDescription, LintResult } from './extensions-contract-types.d.ts' */

const howDescription = z.object({
  covers: z.array(z.string()),
  limitations: z.array(z.object({
    description: z.string(),
    locations: z.array(z.object({ file: z.string(), line: z.number() }).strict()).optional(),
    additionalLocations: z.number().optional(),
  }).strict()),
  files: z.array(z.string()).optional(),
}).strict();

const lintResult = z.object({
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  notices: z.array(z.string()),
  fileCount: z.int().nonnegative(),
  incomplete: z.array(z.string()).optional(),
}).strict();

/**
 * @param {unknown} value
 * @returns {HowDescription}
 */
export function parseHow (value) {
  return howDescription.parse(value);
}

/**
 * @param {unknown} value
 * @returns {LintResult}
 */
export function parseLintResult (value) {
  return lintResult.parse(value);
}
