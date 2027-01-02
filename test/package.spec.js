/**
 * package.spec.js — the gate for the scripts themselves.
 *
 * A broken npm script is the one kind of defect that reports success by construction:
 * `npm run fix` printed its banner, exited 0, and changed nothing, in the repo whose whole
 * thesis is that a guard which DROPS a value must also REPORT it. Nothing in `check:*` reads
 * `package.json`'s own script strings, so the script list is the last unlinted island.
 *
 * WHAT THIS FILE ASSERTS IS A CLASS, NOT AN INSTANCE. `fix:ast-grep` is the one script that
 * had the defect; a test pinning that one string would go green the moment someone wrote the
 * same mistake into a tenth script. So the check quantifies over every `run-s`/`run-p` value.
 *
 * It is a UNIT test over strings, deliberately: spawning `npm run` for each script would be
 * slow, would execute the very side effects `brand:*` exists to produce, and would still not
 * distinguish "forwarded the flag" from "silently dropped it" without parsing the banner.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

/**
 * The annotation is on the PARSE, not on the destructure — `JSON.parse` returns `any`, and a
 * type comment on `const { scripts } = pkg` describes the binding while leaving the source
 * untyped, so every index read below stays implicitly `any` and the file lints its own subject
 * without checking it.
 *
 * Asserting the shape rather than guarding it is honest here for one reason only: this is the
 * repo's OWN `package.json`. If it is not this shape, nothing else in the repo runs either.
 *
 * @type {{ scripts: Record<string, string> }}
 */
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const { scripts } = pkg;

/**
 * Split a task string the way a shell would: on whitespace, but keeping a double-quoted
 * run tied together as ONE token.
 *
 * That distinction is the whole subject. `run-s check:ast-grep -- --update-all` passes
 * npm-run-all2 four arguments, and it treats the trailing two as args-to-forward — which it
 * then drops, because no task named a placeholder to receive them. Quoting makes it ONE task
 * token carrying its own arguments, which is the form that survives.
 *
 * @param {string} value
 * @returns {string[]}
 */
function tokenize (value) {
  return value.match(/"[^"]*"|\S+/g) ?? [];
}

/**
 * Does this `run-s`/`run-p` value pass trailing arguments that nothing can receive?
 *
 * npm-run-all2 forwards args after a bare `--` only into tasks carrying a `{1}`/`{@}`/`{*}`
 * placeholder. With no placeholder anywhere, the args are discarded in silence — no warning,
 * no non-zero exit, and the delegated script's echoed command line looks correct because it
 * simply lacks the flag.
 *
 * @param {string} value
 * @returns {boolean}
 */
function dropsTrailingArgs (value) {
  const tokens = tokenize(value);
  const separator = tokens.indexOf('--');

  // A bare `--` with nothing after it forwards nothing and drops nothing.
  if (separator === -1 || separator === tokens.length - 1) return false;

  return !tokens.some(token => /\{(?:@|\*|\d+)\}/.test(token));
}

describe('npm scripts — a run-s that silently drops its own arguments', () => {
  const delegating = Object.entries(scripts).filter(([, value]) => /^run-[sp]\b/.test(value));

  it('there ARE delegating scripts — otherwise this suite quantifies over nothing', () => {
    // The failure mode of a quantified test is an empty domain: it passes loudest when it
    // covers least. `test/cli.spec.js` learned this the same way.
    assert.ok(delegating.length > 5, `expected several run-s/run-p scripts, found ${delegating.length}`);
  });

  for (const [name, value] of delegating) {
    it(`\`${name}\` forwards every argument it passes`, () => {
      assert.equal(
        dropsTrailingArgs(value),
        false,
        `"${name}": "${value}" — npm-run-all2 discards args after a bare \`--\` unless a task ` +
        'carries {1}/{@}/{*}. Quote the task with its arguments instead: run-s "task -- --flag".'
      );
    });
  }
});

describe('the tokenizer itself — a guard whose parser is wrong is not a guard', () => {
  // Asserted directly, because every verdict above rests on it and a silent parser bug would
  // make this whole file report success over an empty question.
  it('flags the exact shape that shipped broken', () => {
    assert.equal(dropsTrailingArgs('run-s check:ast-grep -- --update-all'), true);
  });

  it('accepts the quoted form that actually forwards', () => {
    assert.equal(dropsTrailingArgs('run-s "check:ast-grep -- --update-all"'), false);
  });

  it('accepts a placeholder, which is the other way args survive', () => {
    assert.equal(dropsTrailingArgs('run-s "build {@}" -- --flag'), false);
  });

  it('is not fooled by a plain glob script with no arguments at all', () => {
    assert.equal(dropsTrailingArgs('run-s check test:*'), false);
  });

  it('treats a trailing bare `--` as harmless, because it forwards nothing', () => {
    assert.equal(dropsTrailingArgs('run-s build --'), false);
  });
});

/**
 * The scripts a `run-s`/`run-p` script starts directly.
 *
 * @param {string} name
 * @returns {string[]}
 */
function startedBy (name) {
  if (!/^run-[sp]\b/.test(scripts[name] ?? '')) return [];
  return tokenize(scripts[name] ?? '').slice(1).flatMap(token => {
    const [task = ''] = token.replaceAll('"', '').split(' ');
    const prefix = task.endsWith(':*') ? task.slice(0, -1) : undefined;
    return Object.keys(scripts).filter(other => prefix === undefined
      ? other === task
      : other.startsWith(prefix) && !other.slice(prefix.length).includes(':'));
  });
}

describe('the gate topology AGENTS.md documents', () => {
  it('`npm test` is the FULL gate — checks THEN tests', () => {
    // AGENTS.md's first rule about this repo, and the one that was broken once before:
    // `run-p check:*` does not match `test`, so removing a `check:test` script silently
    // dropped tests from the gate. `test` must reach both halves.
    assert.equal(scripts['test'], 'run-s check test:*');
  });

  it('there is no `check:test` — tests are NOT inside `check`', () => {
    // Deliberate: CI runs them via a dedicated job, and `npm test` is the local full gate.
    // Re-adding one would reopen the trap above from the other side.
    assert.equal(scripts['check:test'], undefined);
  });

  it('no script reaches itself through its own glob', () => {
    // `brand: run-s brand:*` plus an alias `brand:build: run-s brand` loops forever, and the
    // Pages workflow runs `brand`. Nothing in the gate executes it, so only this can notice.
    for (const name of Object.keys(scripts)) {
      const seen = new Set(startedBy(name));
      for (const reached of seen) for (const next of startedBy(reached)) seen.add(next);
      assert.ok(!seen.has(name), `"${name}" runs itself`);
    }
  });

  it('no mutating generator has joined `check:*` or `test:*`', () => {
    // `brand-check` is spelled with a HYPHEN precisely so `run-s brand:*` cannot pick up the
    // verifier, and so no `check:*`/`test:*` glob can pick up a script that WRITES.
    const gated = Object.keys(scripts).filter(n => /^(?:check|test):/.test(n));
    const mutating = gated.filter(n => /^(?:fix|brand|build|clean)/.test(scripts[n] ?? ''));

    assert.deepEqual(mutating, []);
  });
});
