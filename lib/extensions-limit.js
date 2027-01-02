/** An extension that never answers must not take the answer with it. */
const DEFAULT_TIMEOUT = 30_000;

/** `setTimeout()` takes anything above this, `Infinity` too, to mean 1 ms. */
const MAX_TIMEOUT = 2_147_483_647;

let timedOut = false;

/**
 * Whether anything was given up on. It may still hold a socket or a child process open, and then the
 * process would not end by itself.
 *
 * @returns {boolean}
 */
export function hasTimedOut () {
  return timedOut;
}

/**
 * Run a hook with a deadline. The timer is not unref'd: a hook that waits for nothing would
 * otherwise let the process end without an answer.
 *
 * @template T
 * @param {(signal: AbortSignal) => T|Promise<T>} hook
 * @param {number} [timeout]
 * @returns {Promise<T>}
 */
export async function withDeadline (hook, timeout = DEFAULT_TIMEOUT) {
  const controller = new AbortController();
  /** @type {NodeJS.Timeout|undefined} */
  let timer;
  /** @type {Promise<never>} */
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      const error = new Error(`no answer within ${timeout} ms`);
      reject(error);
      controller.abort(error);
    }, Math.min(timeout, MAX_TIMEOUT));
  });
  try {
    return await Promise.race([(async () => hook(controller.signal))(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A copy that nothing can change, for handing to code that must not affect the answer.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function frozenCopy (value) {
  const copy = structuredClone(value);
  /** @type {unknown[]} */
  const pending = [copy];
  while (pending.length) {
    const next = pending.pop();
    if (typeof next !== 'object' || next === null || Object.isFrozen(next)) continue;
    Object.freeze(next);
    /** @type {unknown[]} */
    const children = Object.values(next);
    for (const child of children) pending.push(child);
  }
  return copy;
}
