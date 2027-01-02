/**
 * format.js — output.
 *
 * Use Node's styleText for emphasis on a terminal. See PRODUCT.md for
 * the dependency tradeoffs and when to revisit markdown-or-chalk.
 *
 * The stdout/stderr split is load-bearing, not stylistic:
 *
 *   stdout = THE ANSWER   (parsed by hooks, skills, `jq`)
 *   stderr = COPIES       (only diagnostics already in a JSON answer)
 *
 * The tracker's absent-store bug survived for months precisely because it put its
 * only real signal on stderr. Anything a caller must not miss goes to stdout and is
 * reflected in the exit code. Nothing important is ever whispered.
 */

import { env, stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import { plainText } from './utils/plain-text.js';

/** @import { LintResult, SourceExcerpt } from './extensions-contract-types.d.ts' */

/**
 * Add emphasis only after sanitizing project text. Keep the same words
 * and punctuation in a pipe, with NO_COLOR, and on a plain terminal.
 *
 * @param {string} text
 * @returns {string}
 */
export function emphasis (text) {
  return stdout.isTTY && !env['NO_COLOR'] ? styleText('bold', text) : text;
}

/** @returns {string} */
export function howCommand () {
  return '`' + emphasis('diarie how') + '`';
}

/**
 * Print the answer as JSON. Two-space indent — these get read by humans in
 * terminals at least as often as by `jq`.
 *
 * @param {unknown} value
 * @returns {void}
 */
export function jsonOut (value) {
  // TODO: Should have some error handling, no?
  // JSON.stringify leaves these as they are, and a terminal acts on some of them. Escaped, they parse the same.
  const text = JSON.stringify(value, undefined, 2)
    .replaceAll(/[\u007F-\u009F\u2028-\u202E\u2066-\u2069]/g, char => `\\u${char.codePointAt(0)?.toString(16).padStart(4, '0')}`);
  stdout.write(text + '\n');
}

/**
 * Print the answer as text.
 *
 * @param {string[]} text
 * @returns {void}
 */
export function textOut (...text) {
  const joinedText = text.join('\n');
  stdout.write(joinedText.endsWith('\n') ? joinedText : joinedText + '\n');
}

/**
 * A reader can pipe JSON into a filter that hides problems. Repeat the
 * diagnostics from that very answer for the terminal. Plain text already
 * displays them. There is no separate message for a command to supply.
 *
 * @template {Partial<Pick<LintResult,'warnings'|'errors'>>} Report
 * @param {Report} answer
 * @returns {void}
 */
export function jsonReport (answer) {
  jsonOut(answer);
  const { errors = [], warnings = [] } = answer;
  for (const message of new Set([...warnings, ...errors])) {
    stderr.write(plainText(`diarie: ${message}`) + '\n');
  }
}

/**
 * Render a value the store REFUSED, for the message that refuses it.
 *
 * ONE AUTHORITY, because there are two refusers — the loader (`store/load-tasks.js`) warns and
 * keeps going, `validate.js` errors and exits 2 — and they must describe the same bytes the same
 * way. They briefly did not, and both renderings were wrong in a different direction:
 *
 *   JSON.stringify(new Date('2026-05-30'))  ->  "2026-05-30T00:00:00.000Z"
 *
 * a QUOTED STRING, inside a sentence whose whole claim is that the value is not a string. So the
 * commonest hand-edit slip in this store — an unquoted `updated: 2026-05-30`, which YAML parses
 * as a *date* — was the one case the complaint read as nonsense.
 *
 *   `${new Date('2026-05-30')}`  ->  "Fri Jan 01 2021 01:00:00 GMT+0100 (Central European …)"
 *
 * worse in a way that hides: `String(date)` is LOCALE- AND TIMEZONE-DEPENDENT, so the same store
 * produces different text on a developer's machine and on CI (UTC), and any test pinning it is
 * flaky by construction rather than by accident.
 *
 * A reporting path that renders the reported value wrongly fails the same law it serves — it just
 * fails one step later. Quoting is the entire fix, so the message has to say so.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function renderRejected (value) {
  if (value instanceof Date) return `${JSON.stringify(value)} (a YAML date, not a string — put it in quotes)`;

  // A YAML alias may refer to a parent, or repeat a large subtree. The
  // diagnostic must still fit alongside the other rows in the result.
  const seen = new WeakSet();
  try {
    return JSON.stringify(value, (_key, /** @type {unknown} */ part) => {
      if (part !== null && typeof part === 'object') {
        if (seen.has(part)) return '[repeated reference]';
        seen.add(part);
      }
      return part;
    }) ?? `(${typeof value})`;
  } catch {
    return `(unprintable ${typeof value})`;
  }
}

/**
 * @param {string} heading
 * @param {string} mark
 * @param {readonly string[]} messages
 * @returns {string[]}
 */
function messageList (heading, mark, messages) {
  if (!messages.length) return [];
  return [heading, ...[...new Set(messages)].map(message => plainText(`  ${mark} ${message}`))];
}

/**
 * What is wrong with the input, as lines for STDOUT. An answer computed from a broken source has to
 * say so on the same stream: callers routinely discard stderr. Laid out as `validate` does it.
 *
 * @param {Partial<Pick<LintResult,'errors'|'warnings'|'excerpts'>>} problems
 * @returns {string[]}
 */
export function problemLines ({ errors = [], excerpts, warnings = [] }) {
  return [...messageList('Warnings:', '~', warnings), ...messageList('Errors:', '-', errors), ...excerptLines(excerpts)];
}

/**
 * @param {Pick<LintResult,'errors'|'warnings'|'excerpts'>} problems
 * @returns {Partial<Pick<LintResult,'errors'|'warnings'|'excerpts'>>}
 */
export function problemFields ({ errors, excerpts, warnings }) {
  return {
    ...(warnings.length && { warnings }),
    ...(errors.length && { errors }),
    ...(excerpts?.length && { excerpts }),
  };
}

/**
 * Keep surrounding lines out of the report. Point into the source directly
 * when terminal cell widths may differ from UTF-16 offsets.
 *
 * @param {SourceExcerpt[]} [excerpts]
 * @returns {string[]}
 */
export function excerptLines (excerpts = []) {
  return excerpts.flatMap(({ column, file, line, startColumn = 1, text }) => {
    const label = plainText(`  ${file}:${line}:${column}`);
    const left = text.slice(0, column - startColumn);
    const visible = plainText(text.replaceAll('\t', '→'));
    const prefix = startColumn === 1 ? '    | ' : '  … | ';
    if (/^[\u0020-\u007E\t]{0,100}$/.test(left)) {
      return [label, prefix + visible, '    | ' + ' '.repeat(left.length) + '^'];
    }
    return [label, prefix + visible];
  });
}
