import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { loadProject } from 'diarie';
import { factNamespace, nativeId, parseSnapshot } from 'diarie/extensions';

import { worthChecking } from '../lib/evidence.js';
import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { computeReady } from '../lib/project-compute.js';
import { reconcileProject } from '../lib/reconcile.js';
import { ANSWER_RE } from '../lib/schema.js';

/** @import { ExtensionPlugin, EvidenceObservation } from 'diarie/extensions' */

const root = tmpdir();

/**
 * @param {string} status
 * @param {{answered?:string[],checked?:boolean,reopened?:string,updated?:string,url?:string}} [options]
 * @returns {{name:string,readSnapshot:() => Promise<ReturnType<typeof parseSnapshot>>}}
 */
function work (status, { checked, url, ...fields } = {}) {
  const key = { namespace: 'n', id: 'A' };
  return {
    name: 'work',
    readSnapshot: async () => parseSnapshot({
      protocol: 1,
      provider: 'work',
      scope: 'work',
      facts: [
        { kind: 'declaration', entity: 'task', key, payload: { status, type: 'task', ...fields }, at: url ? { url } : { file: 'w' } },
        ...(checked === undefined
          ? []
          : [{
              kind: 'observation',
              role: 'checklist',
              nativeId: '1',
              about: key,
              payload: { title: 'Box', checked, headings: [], links: [], issueRefs: [] },
              at: { file: 'w', start: 3, end: 3, unit: 'line' },
            }]),
      ],
      diagnostics: [],
      coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
    }),
  };
}

/**
 * @param {string} [id]
 * @param {Partial<Pick<EvidenceObservation, 'at'> & EvidenceObservation['payload']>} [options]
 * @returns {ExtensionPlugin}
 */
function witness (id = 'A', { at = { revision: 'abcdef1234567' }, ...payload } = {}) {
  /** @type {EvidenceObservation} */
  const evidence = {
    kind: 'observation',
    role: 'evidence',
    nativeId: nativeId('1'),
    about: { namespace: factNamespace('n'), id },
    payload: { claim: 'completes', title: 'did it', date: '2026-05-05', ...payload },
    at,
  };
  return { name: 'witness', contribute: async () => ({ observations: [evidence], coverage: [{ scope: 's', claim: 'c', state: 'complete' }] }) };
}

test('evidence is worth checking while its task is open, until the task answers it', async () => {
  const url = 'https://example.com/1';
  for (const [status, options, evidence, expected] of /** @type {const} */ ([
    ['pending', {}, {}, 1],
    ['in_progress', {}, {}, 1],
    ['completed', {}, {}, 0],
    ['cancelled', {}, {}, 0],
    // Someone touched the task. That is not an answer.
    ['pending', { updated: '2026-05-06' }, {}, 1],
    ['pending', { answered: ['abcdef1 one part is left'] }, {}, 0],
    ['pending', { answered: ['ABCDEF1234567 one part is left'] }, {}, 0],
    ['pending', { answered: ['bcdef12 of another commit'] }, {}, 1],
    ['pending', { answered: ['abcdef'] }, {}, 1],
    ['pending', { answered: ['abcdef1'] }, {}, 1],
    ['pending', { answered: [`${url} still open`] }, { at: { url } }, 0],
    ['pending', { answered: [`${url}2 still open`] }, { at: { url } }, 1],
    ['pending', { answered: ['abcdef1 one part is left'] }, { at: { file: 'w' } }, 1],
    ['pending', { reopened: '2026-05-05', url }, {}, 0],
    ['pending', { reopened: '2026-05-04', url }, {}, 1],
    ['pending', { url }, { merged: false }, 0],
    ['pending', { url }, { merged: true }, 1],
    ['pending', { url }, {}, 1],
    // The file is on the same branch as the commit, so there is nothing to wait for.
    ['pending', {}, { merged: false }, 1],
  ])) {
    /** @type {Parameters<typeof work>[1]} */
    const fields = 'answered' in options ? { answered: [...options.answered] } : options;
    const source = work(status, fields);
    const project = await loadProject({ root, only: [source, witness('A', evidence)] });
    assert.equal(project.contributions[0]?.error, undefined);
    assert.equal(worthChecking(project).length, expected, JSON.stringify([status, options, evidence]));
    const without = await loadProject({ root, only: [source] });
    assert.deepEqual(computeReady(project), computeReady(without));
  }
});

/**
 * @param {boolean} checked
 * @returns {Promise<ReturnType<typeof worthChecking>>}
 */
async function doubtsOf (checked) {
  return worthChecking(await loadProject({ root, only: [work('pending', { checked })] }));
}

test('a checked item about an open task is worth checking too', async () => {
  assert.deepEqual(await doubtsOf(true), [{
    id: 'n/A', status: 'pending', evidence: [{ from: 'checklist', title: 'Box', at: { file: 'w', line: 3 } }],
  }]);
  assert.deepEqual(await doubtsOf(false), []);
});

test('ambiguous task IDs never direct evidence or suggested edits to the wrong file', async () => {
  const first = { namespace: 'n', id: 'A/B' };
  const clean = { namespace: 'n', id: 'C' };
  for (const other of [first, { namespace: 'n/A', id: 'B' }]) {
    const declarations = [first, other, clean].map((key, index) => ({
      kind: 'declaration', entity: 'task', key, payload: { status: 'pending', type: 'task' }, at: { file: String(index) },
    }));
    for (const facts of [declarations, declarations.toReversed()]) {
      const source = {
        name: 'work',
        readSnapshot: async () => parseSnapshot({
          protocol: 1,
          provider: 'work',
          scope: 'work',
          diagnostics: [],
          coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
          facts: [
            ...facts,
            { kind: 'declaration', entity: 'task', key: { namespace: 'n', id: 'D' }, payload: { status: 'completed', type: 'task' }, at: { file: 'd' } },
            { kind: 'relation', relation: 'depends-on', from: { namespace: 'n', id: 'D' }, to: first, at: { file: 'd' } },
          ],
        }),
      };
      const project = await loadProject({ root, only: [source, witness('A/B'), { ...witness('C'), name: 'second' }] });
      assert.ok(project.validation.errors.length);
      assert.deepEqual(worthChecking(project).map(({ id }) => id), ['n/C']);
      assert.deepEqual(reconcileProject(project).disagreements.map(({ at, id }) => [id, at]), [['n/C', { file: '2' }]]);
    }
  }
});

test('evidence about a task that no source declares is the extension\'s mistake', async () => {
  const { contributions } = await loadProject({ root, only: [work('pending'), witness('GONE')] });
  assert.match(contributions[0]?.error ?? '', /evidence about "n\/GONE", which no extension declares/);
});

test('evidence has to say where it was looked for, above all when there is none', async () => {
  const quiet = { name: 'quiet', contribute: async () => ({ observations: [] }) };
  const { contributions } = await loadProject({ root, only: [work('pending'), quiet] });
  assert.match(contributions[0]?.error ?? '', /Evidence needs coverage/);
});

test('evidence has to have a name that a task can answer', async () => {
  for (const [at, valid] of /** @type {const} */ ([
    [{ revision: 'abcdef1' }, true], [{ revision: 'r1234' }, false], [{ revision: 'abcdef' }, false],
    [{ url: "https://example.com/it's" }, true], [{ url: 'https://example.com/a b' }, false],
  ])) {
    const { contributions } = await loadProject({ root, only: [work('pending'), witness('A', { at })] });
    assert.equal(contributions[0]?.error === undefined, valid, JSON.stringify(at));
    assert.equal(ANSWER_RE.test(`${'url' in at ? at.url : at.revision} why`), valid || 'url' in at, 'what is allowed can be answered');
  }
});

test('ready shows evidence from Git without letting it change the answer, --strict or the exit code', t => {
  const dir = mkdtempSync(join(tmpdir(), 'diarie-evidence-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const origin = join(dir, 'origin');
  const tasks = join(origin, TRACKER_DIRS[0], 'tasks');
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tasks, 'tasks-a.yml'), 'tasks:\n  - {id: T-1, title: One, status: pending, type: task}\n');
  const git = (/** @type {string[]} */ ...args) => {
    const result = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('init', '--quiet', origin);
  git('-C', origin, 'add', '.');
  git('-C', origin, 'commit', '--quiet', '-m', 'first');
  git('-C', origin, 'commit', '--quiet', '--allow-empty', '-m', 'feat: \u001B[31mdone\n\nCloses T-1');
  const shallow = join(dir, 'shallow');
  git('clone', '--quiet', '--depth=1', `file://${origin}`, shallow);

  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const ready = (/** @type {string[]} */ ...args) => spawnSync(process.execPath, [cli, 'ready', '--root', shallow, ...args], { encoding: 'utf8' });
  const text = ready('--extension', 'git', '--strict');
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /^ {2}a\/T-1 .*One$/m);
  assert.match(text.stdout, /^Incomplete \(partial\) — the Git history of HEAD: this is a shallow clone$/m);
  assert.match(text.stdout, /^Worth checking \(1\)\n {2}a\/T-1 is pending, but git [\da-f]{10} \(\d{4}-\d\d-\d\d\) says it is done: feat: done$/m);

  const { contributions, worthChecking: doubts, ...rest } = JSON.parse(ready('--extension', 'git', '--json').stdout);
  assert.equal(contributions[0].observations.length, 1);
  assert.equal(doubts[0].id, 'a/T-1');
  assert.deepEqual(rest, JSON.parse(ready('--json').stdout));
});

test('one abbreviated answer cannot settle two revisions of the same task', async () => {
  const first = 'abcdef123456';
  const second = 'abcdef198765';
  const a = witness('A', { at: { revision: first } });
  const b = { ...witness('A', { at: { revision: second } }), name: 'other' };
  const task = work('pending', { answered: ['ABCDEF1 still unfinished'] });
  for (const only of [[task, a, b], [task, b, a]]) {
    const project = await loadProject({ root, only });
    assert.equal(worthChecking(project)[0]?.evidence.length, 2);
    const { disagreements, settled } = reconcileProject(project);
    assert.deepEqual(settled, []);
    const [claim] = disagreements;
    assert.ok(claim?.kind === 'claimed-done');
    assert.deepEqual(claim.ambiguous, ['ABCDEF1 still unfinished']);
    assert.equal(claim.unmatched, undefined);
  }

  const same = { ...witness('A', { at: { revision: first.toUpperCase() } }), name: 'again' };
  const repeated = reconcileProject(await loadProject({ root, only: [task, a, same] }));
  assert.deepEqual(repeated.disagreements, []);
  assert.equal(repeated.settled[0]?.evidence.length, 2);
  const specific = work('pending', { answered: ['abcdef12 still unfinished'] });
  const result = reconcileProject(await loadProject({ root, only: [specific, a, b] }));
  assert.deepEqual(result.settled[0]?.evidence[0]?.at, { revision: first });
  const [remaining] = result.disagreements;
  assert.ok(remaining?.kind === 'claimed-done');
  assert.deepEqual(remaining.evidence[0]?.at, { revision: second });
});
