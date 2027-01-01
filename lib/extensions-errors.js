import { isErrorWithCode } from '@voxpelli/typed-utils';
import { prettifyError } from 'zod';

import { InputError } from './utils/errors.js';

/** @import { ZodError } from 'zod' */

/**
 * An error with what caused it. `fetch` only says that it failed, and the reason is in its cause.
 * An extension can have put the cause in its own message, so say nothing twice.
 *
 * @param {unknown} err
 * @returns {string}
 */
function reasonOf (err) {
  let reason = String(err);
  let cause = err;
  for (let depth = 0; depth < 5; depth++) {
    cause = cause instanceof Error ? cause.cause : undefined;
    if (!(cause instanceof Error)) break;
    // A failed command has its output last. Several refused addresses have only a code.
    const text = isZodError(cause)
      ? prettifyError(cause)
      : (cause.message.trim().split('\n').at(-1) || (isErrorWithCode(cause) ? String(cause.code) : ''));
    if (text && !reason.includes(text)) reason += `: ${text}`;
  }
  return reason;
}

/**
 * An extension may bring its own copy of zod, so `instanceof` would miss its errors.
 *
 * @param {unknown} value
 * @returns {value is ZodError}
 */
function isZodError (value) {
  return value instanceof Error && value.name === 'ZodError' && 'issues' in value && Array.isArray(value.issues);
}

/**
 * A rejection can be any value. Even reading its code, message or cause
 * can throw. Keep all inspection inside this boundary.
 *
 * @param {unknown} err
 * @returns {{code:string,message:string,input?:InputError,invalid?:boolean}}
 */
export function describeFailure (err) {
  try {
    if (isZodError(err)) return { code: 'ECONFIG', message: prettifyError(err), invalid: true };
    const code = isErrorWithCode(err) && !('syscall' in err) ? err.code : undefined;
    return {
      code: typeof code === 'string' && /^E[A-Z]+$/.test(code) ? code : 'EEXTENSION',
      message: reasonOf(err),
      ...(err instanceof InputError && { input: err }),
    };
  } catch {
    return { code: 'EEXTENSION', message: 'Extension failed with an unreadable error' };
  }
}

/**
 * @param {unknown} err
 * @returns {{code:string,error:string}}
 */
export function contributionFailure (err) {
  const { code, invalid, message } = describeFailure(err);
  return invalid ? { code: 'EEXTENSION', error: `invalid answer:\n${message}` } : { code, error: message };
}
