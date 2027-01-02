import { z } from 'zod';

/** @import { SnapshotDiagnostic, SourceExcerpt } from './extensions-contract-types.d.ts' */
/** @import { Project } from './project.js' */

// Keep the location hint in plain coverage notes, including JSON. The CLI
// can put this final sentence on its own line and highlight the command.
export const locationHint = 'Run diarie how for locations.';

export const inputEffect = z.enum(['changed', 'omitted']);

export const sourceExcerpt = z.object({
  file: z.string().min(1),
  line: z.int().positive(),
  column: z.int().positive(),
  startColumn: z.int().positive().optional(),
  text: z.string().regex(/^[^\n\r]*$/),
}).strict().refine(({ column, startColumn = 1, text }) => column >= startColumn && column - startColumn <= text.length, 'Column outside the excerpt');

/**
 * Keep the original text for JSON. Only the terminal renderer expands tabs.
 *
 * @param {SnapshotDiagnostic[]} diagnostics
 * @returns {{excerpts?: SourceExcerpt[]}}
 */
export function sourceExcerpts (diagnostics) {
  const excerpts = diagnostics.flatMap(({ at }) => at && 'line' in at ? [at] : []);
  return excerpts.length ? { excerpts } : {};
}

/**
 * A read shows dropped or changed input and errors. Leave validation-only
 * advice (and any source lines it quotes) to validate.
 *
 * @param {Pick<Project,'diagnostics'|'validation'|'warnings'>} project
 * @returns {{errors:string[],warnings:string[],excerpts?:SourceExcerpt[]}}
 */
export function readProblems ({ diagnostics, validation, warnings }) {
  const relevant = diagnostics.filter(d => d.severity === 'error' || (d.severity === 'warning' && d.effect));
  return { errors: validation.errors, warnings, ...sourceExcerpts(relevant) };
}
