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

/** @import { ContributorPlugin, EvidenceObservation } from 'diarie/extensions' */

const root = tmpdir();

/**
 * @param {string} status
 * @param {{updated?:string,checked?:boolean}} [options]
 * @returns {{name:string,readSnapshot:() => Promise<ReturnType<typeof parseSnapshot>>}}
 */
function work (status, { checked, updated } = {}) {
  const key = { namespace: 'n', id: 'A' };
  return {
    name: 'work',
    readSnapshot: async () => parseSnapshot({
      protocol: 1,
      provider: 'work',
      scope: 'work',
      facts: [
        { kind: 'declaration', entity: 'task', key, payload: { status, type: 'task', ...(updated && { updated }) }, at: { file: 'w' } },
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
 * @returns {ContributorPlugin}
 */
function witness (id = 'A') {
  /** @type {EvidenceObservation} */
  const evidence = {
    kind: 'observation',
    role: 'evidence',
    nativeId: nativeId('1'),
    about: { namespace: factNamespace('n'), id },
    payload: { claim: 'completes', title: 'did it', date: '2026-05-05' },
    at: { revision: 'abc' },
  };
  return { name: 'witness', contribute: async () => ({ observations: [evidence], coverage: [{ scope: 's', claim: 'c', state: 'complete' }] }) };
}

test('evidence is worth checking only while its task is open and untouched since', async () => {
  for (const [status, updated, expected] of /** @type {const} */ ([
    ['pending', undefined, 1],
    ['in_progress', undefined, 1],
    ['completed', undefined, 0],
    ['cancelled', undefined, 0],
    ['pending', '2026-05-04', 1],
    ['pending', '2026-05-05', 1],
    ['pending', '2026-05-06', 0],
  ])) {
    const source = work(status, updated === undefined ? {} : { updated });
    const project = await loadProject({ root, sources: [source], extensions: [witness()] });
    assert.equal(worthChecking(project).length, expected, `${status} ${updated}`);
    const without = await loadProject({ root, sources: [source], extensions: [] });
    assert.deepEqual(computeReady(project), computeReady(without));
  }
});

/**
 * @param {boolean} checked
 * @returns {Promise<ReturnType<typeof worthChecking>>}
 */
async function doubtsOf (checked) {
  return worthChecking(await loadProject({ root, sources: [work('pending', { checked })], extensions: [] }));
}

test('a checked item about an open task is worth checking too', async () => {
  assert.deepEqual(await doubtsOf(true), [{
    id: 'n/A', status: 'pending', evidence: [{ from: 'checklist', title: 'Box', at: { file: 'w', line: 3 } }],
  }]);
  assert.deepEqual(await doubtsOf(false), []);
});

test('evidence about a task that no source declares is the extension\'s mistake', async () => {
  const { contributions } = await loadProject({ root, sources: [work('pending')], extensions: [witness('GONE')] });
  assert.match(contributions[0]?.error ?? '', /evidence about "n\/GONE", which no source declares/);
});

test('evidence has to say where it was looked for, above all when there is none', async () => {
  const quiet = { name: 'quiet', contribute: async () => ({ observations: [] }) };
  const { contributions } = await loadProject({ root, sources: [work('pending')], extensions: [quiet] });
  assert.match(contributions[0]?.error ?? '', /Evidence needs coverage/);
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
