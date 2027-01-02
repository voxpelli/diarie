/**
 * Unit tests for the WORK stage of each command.
 *
 * This file is the point of the four-part command shape. `doTheWork` returns a typed
 * `WorkResult` and prints nothing, so every assertion below runs IN-PROCESS: no spawn,
 * no stdout capture, no env seam.
 *
 * `init` is the exception, and it is named rather than disguised: it has no `doTheWork`.
 * Its work is `initStore`, which lives in `lib/extensions/diarium/store/init.js` because
 * creating a store is the Diarium extension's job. What the shape actually buys — work that is assertable without a
 * spawn — is preserved, which is why this file can drive it beside the other three. It is
 * imported under its real name below: aliasing it to `initWork` would have made the suite
 * read as evidence for a convention `init` does not follow, and a test that misdescribes
 * its subject is the cheapest possible false claim to ship.
 *
 * That matters concretely. The one test that previously tried to drive the CLI
 * in-process had to monkey-patch `process.stdout.write` — which, under `node --test`,
 * swallows the runner's own TAP stream. It silently dropped 40 of 54 results while
 * still printing "pass". The seam tested here is what makes that hack unnecessary.
 *
 * The file-IO path end-to-end (exit codes, flag dispatch, the stdout/stderr split)
 * stays in `cli.spec.js`, which SPAWNS — as the reference does (compare-eslint-configs
 * splits `audit.spec.js` from `audit.cli.spec.js` on exactly this line).
 */

import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { isErrorWithCode } from '@voxpelli/typed-utils';

import { doTheWork as readyWork } from '../lib/commands/ready.js';
import { doTheWork as statsWork } from '../lib/commands/stats.js';
import { doTheWork as validateWork } from '../lib/commands/validate.js';
import { initStore } from '../lib/extensions/diarium/store/init.js';
import { resolveProject } from '../lib/project.js';

const FIXTURES = fileURLToPath(new URL('fixtures', import.meta.url));

/** @type {string[]} */
const scratch = [];

after(() => {
  for (const dir of scratch) rmSync(dir, { force: true, recursive: true });
});

/**
 * Write a throwaway store whose `tasks/` holds exactly the given files, VERBATIM names
 * included — the mis-named-file cases need to spell a filename wrong on purpose.
 *
 * @param {Record<string, string>} files
 * @returns {string}
 */
function storeHolding (files) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-cmd-'));
  scratch.push(root);
  mkdirSync(join(root, 'diarium', 'tasks'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(root, 'diarium', 'tasks', name), body, 'utf8');
  }
  return root;
}

/**
 * Write a throwaway store and return its root.
 *
 * @param {string} yaml The body of `tasks-backlog.yml`.
 * @returns {string}
 */
function storeWith (yaml) {
  return storeHolding({ 'tasks-backlog.yml': yaml });
}

describe('ready — doTheWork', () => {
  it('returns the PARTITION as data, and says nothing', async () => {
    const result = await readyWork({ filter: undefined, project: await resolveProject({ root: FIXTURES }) });

    assert.equal(result.mode, 'partition');
    assert.ok(result.mode === 'partition'); // narrows the union for the reads below
    assert.equal(result.partition.ready.length, 3);
    assert.equal(result.partition.blocked.length, 1);
    assert.equal(result.partition.needsAttention.length, 0);
    assert.equal(result.ambiguous, false);
    assert.deepEqual(result.warnings, []);
  });

  it('selects by status without losing the coverage of the original read', async () => {
    const result = await readyWork({ filter: 'completed', project: await resolveProject({ root: FIXTURES }) });

    assert.equal(result.mode, 'filter');
    assert.ok(result.mode === 'filter');
    assert.ok(result.selection.tasks.length > 0);
    assert.ok(result.selection.tasks.every(t => t.status === 'completed'));
    assert.equal(result.selection.coverage[0]?.state, 'complete');
  });

  it('COLLECTS the loader\'s complaints as data instead of writing them to stderr', async () => {
    // The seam, demonstrated. `priority: urgent` is not in the enum, so the loader
    // rejects the field and the row silently becomes `medium`. Before this refactor the
    // only way to observe that was to capture a stream that ten call sites discard.
    const root = storeWith([
      'tasks:',
      '  - id: T-1',
      '    title: Bad priority',
      '    status: pending',
      '    type: task',
      '    priority: urgent',
    ].join('\n') + '\n');

    const result = await readyWork({ filter: undefined, project: await resolveProject({ root }) });

    assert.ok(result.mode === 'partition');
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /urgent/);
    // And the consequence is named, not merely the rejection — a guard that DROPS must
    // also REPORT (AGENTS.md results and errors guidance).
    assert.match(result.warnings[0] ?? '', /medium/);
  });

  it('flags AMBIGUITY: nothing ready, yet work exists — claimed, or a cycle', async () => {
    const root = storeWith([
      'tasks:',
      '  - id: T-1',
      '    title: Blocked on a task that never completes',
      '    status: pending',
      '    type: task',
      '    deps: [T-2]',
      '  - id: T-2',
      '    title: Claimed, so T-1 can never be ready',
      '    status: in_progress',
      '    type: task',
    ].join('\n') + '\n');

    const result = await readyWork({ filter: undefined, project: await resolveProject({ root }) });

    assert.ok(result.mode === 'partition');
    assert.equal(result.partition.ready.length, 0);
    assert.equal(result.ambiguous, true);
  });
});

describe('stats — doTheWork', () => {
  it('returns the summary as data', async () => {
    const { summary, warnings } = await statsWork({ days: 30, project: await resolveProject({ root: FIXTURES }) });

    assert.ok(summary.graph);
    assert.ok(summary.graph.total > 0);
    assert.equal(summary.graph.ready, 3);
    assert.ok(Array.isArray(summary.graph?.stale));
    assert.deepEqual(warnings, []);
  });

  it('takes the staleness threshold as an already-validated NUMBER', async () => {
    // The coercion happened in setupCommand (validateStaleFlags). By the time the work
    // runs, `days` cannot be NaN — which is what stops the silent zero-stale answer.
    const { summary } = await statsWork({ days: 0, project: await resolveProject({ root: FIXTURES }) });
    assert.ok(Array.isArray(summary.graph?.stale));
  });
});

describe('validate — doTheWork', () => {
  it('reports a clean store with no errors', async () => {
    const result = await validateWork({ project: await resolveProject({ root: FIXTURES }) });

    assert.deepEqual(result.errors, []);
    assert.equal(result.fileCount, 2);
  });

  it('returns a YAML parse failure as an ERROR, not as a crash', async () => {
    const root = storeWith('tasks:\n  - id: T-1\n   bad indent: [\n');

    const result = await validateWork({ project: await resolveProject({ root }) });

    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0] ?? '', /invalid YAML/);
  });

  it('a mis-named file is a WARNING in the payload, not a stderr-only aside', async () => {
    // It used to be pushed to a `notices` channel that went to stderr and was absent from
    // `--json` — a dropped FILE reported only where no machine consumer looks.
    const result = await validateWork({ project: await resolveProject({ root: storeHolding({ 'tasks_old.yml': 'tasks: []\n' }) }) });

    assert.equal(result.fileCount, 0);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /not matching tasks-\*\.yml/);
  });

  it('…and it is reported even when GOOD files are present', async () => {
    // THE BUG THIS CLOSES. The old predicate was `ignored.length && !names.length`, so the
    // notice fired only for a store with ZERO readable files. A rename typo beside working
    // files — by far the likelier accident — printed nothing on either stream and answered
    // `{"clean": true, "errors": [], "warnings": []}`.
    const result = await validateWork({
      project: await resolveProject({ root: storeHolding({ 'tasks-good.yml': 'tasks: []\n', 'tasks_typo.yml': 'tasks: []\n' }) }),
    });

    assert.equal(result.fileCount, 1);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0] ?? '', /tasks_typo\.yml/);
  });

  it('names the CONSEQUENCE and the opt-out, not just the fact', async () => {
    // The house rule: a guard that DROPS a value must also REPORT it, naming what the
    // reader loses. "(ignored)" said what the tool did, never what it cost.
    const result = await validateWork({ project: await resolveProject({ root: storeHolding({ 'tasks_old.yml': 'tasks: []\n' }) }) });
    const [message = ''] = result.warnings;

    assert.match(message, /MISSING from every count/);
    assert.match(message, /prefix a name with a dot/);
  });

  it('a dot-prefixed file is the opt-out, and stays silent', async () => {
    const result = await validateWork({
      project: await resolveProject({ root: storeHolding({ '.scratch.yml': 'tasks: []\n', 'tasks-good.yml': 'tasks: []\n' }) }),
    });

    assert.deepEqual(result.warnings, []);
  });
});

describe('init — initStore', () => {
  // The ONLY command whose work has a side effect, and the only one whose work was
  // exported and never tested — knip found it the day diarie started running its own gates.
  // Exporting the work and then driving nothing through it has the seam and none of the benefit.

  it('creates the store and REPORTS what it created', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-'));
    scratch.push(root);

    const { created, root: where } = await initStore({ dotted: false, root, slug: 'backlog' });

    assert.equal(where, root);
    assert.ok(created.length > 0);
    assert.ok(existsSync(join(root, 'diarium', 'tasks', 'tasks-backlog.yml')));
    assert.ok(existsSync(join(root, 'diarium', 'decisions')));
  });

  it('rejects an empty root before it can resolve to cwd', async () => {
    await assert.rejects(
      () => initStore({ dotted: false, root: '', slug: 'backlog' }),
      { code: 'EUSAGE' }
    );
  });

  it('honours --slug — the first task file is named, not assumed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-slug-'));
    scratch.push(root);

    await initStore({ dotted: false, root, slug: 'roadmap' });

    assert.ok(existsSync(join(root, 'diarium', 'tasks', 'tasks-roadmap.yml')));
  });

  it('serialises concurrent initialization without truncating the winner', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-race-'));
    scratch.push(root);

    const results = await Promise.allSettled([
      initStore({ dotted: false, root, slug: 'first' }),
      initStore({ dotted: false, root, slug: 'second' }),
    ]);
    const fulfilled = results.filter(result => result.status === 'fulfilled');
    const rejected = results.filter(result => result.status === 'rejected');

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const [rejection] = rejected;
    assert.ok(rejection);
    assert.ok(isErrorWithCode(rejection.reason));
    assert.equal(rejection.reason.code, 'EEXIST');
    const files = readdirSync(join(root, 'diarium', 'tasks'));
    assert.equal(files.length, 1);
  });

  it('serialises concurrent initialization across both store postures', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-race-pair-'));
    scratch.push(root);

    const results = await Promise.allSettled([
      initStore({ dotted: false, root, slug: 'visible' }),
      initStore({ dotted: true, root, slug: 'dotted' }),
    ]);
    const fulfilled = results.filter(result => result.status === 'fulfilled');
    const rejected = results.filter(result => result.status === 'rejected');

    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const [rejection] = rejected;
    assert.ok(rejection);
    assert.ok(isErrorWithCode(rejection.reason));
    assert.equal(rejection.reason.code, 'EEXIST');
    assert.notEqual(
      existsSync(join(root, 'diarium')) && existsSync(join(root, '.diarium')),
      true,
      'created both recognized store postures'
    );
    assert.equal(existsSync(join(root, '.diarium-init-lock')), false);
  });

  for (const slug of ['', 'nested/name', 'has.dot', 'UPPER', 'has space']) {
    it(`rejects the unsafe slug ${JSON.stringify(slug)} before creating anything`, async () => {
      const root = mkdtempSync(join(tmpdir(), 'diarie-init-slug-invalid-'));
      scratch.push(root);

      await assert.rejects(
        () => initStore({ dotted: false, root, slug }),
        (/** @type {Error & {code?: string}} */ err) => {
          assert.equal(err.code, 'EUSAGE');
          assert.match(err.message, /invalid slug/);
          return true;
        }
      );
      assert.equal(existsSync(join(root, 'diarium')), false, 'created a partial store');
    });
  }

  it('REFUSES an existing store, and the refusal carries EEXIST', async () => {
    // Never merge, never overwrite, never "helpfully" back up. The code matters as much as the
    // refusal: a --json consumer must be able to tell this apart from any other input error
    // without regexing a human sentence. It shipped with no code at all.
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-twice-'));
    scratch.push(root);

    await initStore({ dotted: false, root, slug: 'backlog' });
    await assert.rejects(
      () => initStore({ dotted: false, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.name, 'InputError');
        assert.equal(err.code, 'EEXIST');
        assert.match(err.message, /refusing to touch an existing store/);
        return true;
      }
    );
  });

  it('the starter example works beside an existing roadmap when uncommented', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-example-'));
    scratch.push(root);
    const roadmap = join(root, 'ROADMAP.md');
    const original = '## Release\n\n- [ ] Verify on macOS\n';
    writeFileSync(roadmap, original);

    await initStore({ dotted: false, root, slug: 'app' });
    assert.equal(readFileSync(roadmap, 'utf8'), original);
    const file = join(root, 'diarium/tasks/tasks-app.yml');
    const starter = readFileSync(file, 'utf8');
    const rows = starter.split('\n').filter(line => line.startsWith('#   ')).map(line => line.slice(2));
    writeFileSync(file, ['tasks:', ...rows, ''].join('\n'));

    const project = await resolveProject({ root });
    const validation = await validateWork({ project });
    assert.deepEqual(validation.errors, []);
    const result = await readyWork({ filter: undefined, project });
    assert.ok(result.mode === 'partition');
    assert.deepEqual(result.partition.ready.map(task => task.id), ['app/T-1']);
    assert.deepEqual(result.partition.blocked.map(task => task.id), ['app/T-2']);
    assert.equal(result.partition.items?.length, 1);
  });

  it('the store it creates is one `validate` accepts — init must not produce a broken store', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-valid-'));
    scratch.push(root);

    await initStore({ dotted: false, root, slug: 'backlog' });
    const result = await validateWork({ project: await resolveProject({ root }) });

    assert.deepEqual(result.errors, []);
  });
});

describe('init — the store pair', () => {
  // Paths spelled out rather than built from TRACKER_DIRS: these assertions are about the
  // two NAMES, and deriving them from the constant proves only that it equals itself.

  it('--dotted writes the other posture', async () => {
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-dotted-'));
    scratch.push(root);

    const { created } = await initStore({ dotted: true, root, slug: 'backlog' });

    assert.ok(existsSync(join(root, '.diarium', 'tasks', 'tasks-backlog.yml')));
    assert.ok(!existsSync(join(root, 'diarium')));
    assert.ok(created.every(f => f.startsWith('.diarium/')), `created reported ${created.join(', ')}`);
  });

  it('refusing the OTHER posture names the form that is actually there', async () => {
    // The message must name the FOUND form, not the requested one. Told "`.diarium/`
    // already exists" after asking for `.diarium/`, you go looking for a bug in the flag
    // instead of at the visible store sitting in front of you.
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-other-'));
    scratch.push(root);

    await initStore({ dotted: false, root, slug: 'backlog' });
    await assert.rejects(
      () => initStore({ dotted: true, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.code, 'EEXIST');
        assert.match(err.message, /^diarium\//, 'named the requested form, not the one on disk');
        assert.match(err.message, /other posture/);
        return true;
      }
    );
  });

  it('BOTH forms present: ETWOSTORES rather than a third thing on top of an ambiguity', async () => {
    // IN-PROCESS ONLY, and saying so is the point. This asserts what `doTheWork` THROWS; it
    // cannot see what `cli.js` PRINTS, and those two disagreed for a whole release: the error
    // reached cli.js's "genuinely unexpected" branch and produced a stack trace on stderr with
    // an EMPTY stdout — the `--json` caller's founding defect — while this test stayed green
    // the entire time. The `{error, code}`-on-stdout contract belongs to `cli.spec.js`'s
    // error-code table, which drives a spawned binary. Keep both: this one localises the
    // throw, that one owns the contract. Do not read a green here as the contract holding.
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-both-'));
    scratch.push(root);
    mkdirSync(join(root, 'diarium'), { recursive: true });
    mkdirSync(join(root, '.diarium'), { recursive: true });

    await assert.rejects(
      () => initStore({ dotted: false, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.code, 'ETWOSTORES');
        return true;
      }
    );
  });

  it('REFUSES beside a legacy store — ELEGACY, not a second backlog', async () => {
    // The read side answers a legacy store with ENOSTORE, and a helpful caller answers
    // ENOSTORE by running init. Without this the project ends up with TWO backlogs, the
    // old one holding all the work and nothing pointing at it.
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-legacy-'));
    scratch.push(root);
    mkdirSync(join(root, '.diarie', 'tasks'), { recursive: true });

    await assert.rejects(
      () => initStore({ dotted: false, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.code, 'ELEGACY');
        // ABSOLUTE on both sides. A relative pair is correct only when cwd happens to BE the
        // root — and this test's root is a tmpdir reached via `--root`, which is the ordinary
        // case for every automated caller. Pasted from anywhere else, `git mv .diarie diarium`
        // renames a directory in the wrong project. A suggestion you cannot paste is worse
        // than no suggestion: it reads as instructions.
        assert.ok(
          err.message.includes(`git mv ${join(root, '.diarie')} ${join(root, 'diarium')}`),
          `both sides of the git mv must be absolute — got: ${err.message}`
        );
        return true;
      }
    );
    assert.ok(!existsSync(join(root, 'diarium')), 'created a second store anyway');
  });

  it('a FILE on the store path is an InputError, not a raw ENOTDIR from mkdir', async () => {
    // The write-side twin of cli.spec.js's "a FILE named like a store is not a store". The
    // reader correctly refuses to see a file as a store — which left `init` seeing nothing at
    // all, walking into `mkdir`, and throwing ENOTDIR. That is not an `InputError`, so cli.js
    // answers it in its "genuinely unexpected" branch: stack trace on stderr, EMPTY stdout,
    // which a `--json` caller reads as no data. The visible posture makes the collision cheap
    // — `diarium` is an ordinary filename.
    const root = mkdtempSync(join(tmpdir(), 'diarie-init-notdir-'));
    scratch.push(root);
    writeFileSync(join(root, 'diarium'), 'not a store\n', 'utf8');

    await assert.rejects(
      () => initStore({ dotted: false, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.name, 'InputError');
        assert.equal(err.code, 'EEXIST');
        assert.match(err.message, /not a directory/);
        return true;
      }
    );
  });

  it('a FILE as the project root is an InputError before any write', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'diarie-init-root-file-'));
    scratch.push(parent);
    const root = join(parent, 'project');
    writeFileSync(root, 'not a directory\n', 'utf8');

    await assert.rejects(
      () => initStore({ dotted: false, root, slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.name, 'InputError');
        assert.equal(err.code, 'EEXIST');
        assert.match(err.message, /not a directory/);
        return true;
      }
    );
  });

  it('a FILE in the root ancestry is an InputError, not raw ENOTDIR', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'diarie-init-root-ancestor-'));
    scratch.push(parent);
    const blocker = join(parent, 'project');
    writeFileSync(blocker, 'not a directory\n', 'utf8');

    await assert.rejects(
      () => initStore({ dotted: false, root: join(blocker, 'nested'), slug: 'backlog' }),
      (/** @type {Error & {code?: string}} */ err) => {
        assert.equal(err.code, 'EEXIST');
        assert.match(err.message, /not a directory/);
        return true;
      }
    );
  });
});
