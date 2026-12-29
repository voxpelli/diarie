/**
 * `diarie reconcile`, through the real CLI and a real Git history.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import { computeReady, loadProject, reconcileProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';
import { VALID_TYPES } from '../lib/schema.js';

/** @import { TestContext } from 'node:test' */

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url));
const FILE = join(TRACKER_DIRS[0], 'tasks', 'tasks-a.yml');

/**
 * @param {string[]} args
 * @returns {string}
 */
function git (...args) {
  const { status, stderr, stdout } = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_DATE: '2026-05-05T12:00:00Z', GIT_COMMITTER_DATE: '2026-05-05T12:00:00Z' },
  });
  assert.equal(status, 0, stderr);
  return stdout;
}

/**
 * @param {TestContext} t
 * @param {string[]} rows
 * @param {string} [message]
 * @returns {string}
 */
function project (t, rows, message = 'feat: \u001B[31mdone\n\nCloses T-1') {
  const root = mkdtempSync(join(tmpdir(), 'diarie-reconcile-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, TRACKER_DIRS[0], 'tasks'), { recursive: true });
  writeFileSync(join(root, FILE), `tasks:\n${rows.map(row => `  - {title: One, type: task, acceptance_criteria: [works], ${row}}\n`).join('')}`);
  git('init', '--quiet', root);
  git('-C', root, 'add', '.');
  git('-C', root, 'commit', '--quiet', '-m', message);
  return root;
}

/**
 * A missing commit keeps Git in the fixture. Removing .git could let it read a
 * parent repository if the temporary directory happens to be in one.
 *
 * @param {string} root
 */
function breakHistory (root) {
  writeFileSync(join(root, '.git', 'HEAD'), `${'1'.repeat(40)}\n`);
}

/**
 * @param {string} root
 * @param {string[]} args
 * @returns {{code:number|null,out:string}}
 */
function run (root, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [CLI, 'reconcile', '--root', root, ...args], { encoding: 'utf8' });
  return { code: status, out: stdout };
}

test('an open task that a commit says is done comes with both edits, and nothing is written', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const before = readFileSync(join(root, FILE), 'utf8');
  const { code, out } = run(root, '--extension', 'git');
  assert.equal(code, 0, 'a commit message is a claim, not a verdict');
  const lines = out.split('\n');
  assert.equal(lines[0], 'Disagrees (1)');
  assert.equal(lines[1], '  a/T-1 is pending');
  assert.match(lines[2] ?? '', /^ {4}but git [\da-f]{10} \(2026-05-05\) says it is done: feat: done$/);
  assert.equal(lines[3], `    If it is done:    ${FILE}, T-1, status: completed`);
  assert.match(lines[4] ?? '', /T-1, add to answered: \['[\da-f]{10} <what is left>'\]$/);
  assert.equal(lines[6], 'Compared with: git');
  assert.equal(run(root, '--extension', 'git', '--strict').code, 2);
  assert.equal(readFileSync(join(root, FILE), 'utf8'), before);
  assert.equal(git('-C', root, 'status', '--porcelain'), '');
});

test('the edit it suggests settles the claim', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const answer = /(answered: .*)$/m.exec(run(root, '--extension', 'git').out)?.[1];
  const file = join(root, FILE);
  const text = readFileSync(file, 'utf8');

  writeFileSync(file, text.replace('id: T-1', `id: T-1, ${answer?.replace('<what is left>', 'one part')}`));
  const settled = run(root, '--extension', 'git', '--strict');
  assert.equal(settled.code, 0, settled.out);
  assert.match(settled.out, /^Nothing disagrees\. Compared with: git\nAnswered in the task: 1\. Show with --all\.$/m);
  assert.match(run(root, '--extension', 'git', '--all').out, /^Answered in the task \(1\)\n {2}a\/T-1 is still pending\n {4}git .* says it is done: feat: done$/m);
  const json = JSON.parse(run(root, '--extension', 'git', '--json').out);
  assert.deepEqual([json.disagreements, json.settled.length], [[], 1]);

  writeFileSync(file, text.replace('pending', 'completed'));
  assert.deepEqual(JSON.parse(run(root, '--extension', 'git', '--json').out).settled, []);
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
});

test('an answer that a squash or a rebase has cut loose is shown, with what to change', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const file = join(root, FILE);
  const text = readFileSync(file, 'utf8');
  const name = git('-C', root, 'rev-parse', '--short=10', 'HEAD').trim();
  writeFileSync(file, text.replace('id: T-1', `id: T-1, answered: ['${name} one part']`));
  assert.equal(JSON.parse(run(root, '--extension', 'git', '--json').out).settled.length, 1);

  git('-C', root, 'commit', '--quiet', '--amend', '--allow-empty', '-m', 'feat: squashed\n\nCloses T-1');
  const { out } = run(root, '--extension', 'git');
  assert.match(out, new RegExp(`It answers something that was not found\\..*: ${name} one part$`, 'm'));
  const renamed = /answered: change (\S+) to (\S+)$/m.exec(out);
  assert.equal(renamed?.[1], name);
  assert.deepEqual(JSON.parse(run(root, '--extension', 'git', '--json').out).disagreements[0].unmatched, [`${name} one part`]);

  writeFileSync(file, readFileSync(file, 'utf8').replace(name, renamed?.[2] ?? ''));
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
});

test('a claim that could refer to two tasks leaves the comparison incomplete', t => {
  const root = project(t, ['id: T-1, status: pending'], 'Closes T-1');
  writeFileSync(join(root, FILE.replace('tasks-a', 'tasks-b')), 'tasks:\n  - {title: Two, type: task, id: T-1, status: pending, acceptance_criteria: [works]}\n');
  const { code, out } = run(root, '--extension', 'git', '--strict');
  assert.equal(code, 2, out);
  assert.doesNotMatch(out, /Nothing disagrees/);
  assert.match(out, /^Incomplete \(partial\)/m);
  assert.match(out, /^Commit [\da-f]{10} says it completes T-1, which could be a\/T-1 or b\/T-1$/m);
  assert.equal(JSON.parse(run(root, '--extension', 'git', '--json').out).messages.length, 1);
});

test('a completed task that depends on an open one needs no extension to be found', t => {
  const root = project(t, [
    'id: T-1, status: completed, deps: [T-2, T-3, T-4, T-5, T-6, T-7]', 'id: T-2, status: pending', 'id: T-3, status: in_progress',
    'id: T-4, status: completed', 'id: T-5, status: cancelled', 'id: T-6, status: failed', 'id: T-7, status: deferred',
  ]);
  const { disagreements } = JSON.parse(run(root, '--json').out);
  const via = [{ provider: 'diarium', at: { file: FILE } }];
  assert.deepEqual(disagreements, [{
    id: 'a/T-1',
    status: 'completed',
    kind: 'closed-early',
    key: { namespace: 'a', id: 'T-1' },
    provider: 'diarium',
    waitsFor: [
      { id: 'a/T-2', status: 'pending', via }, { id: 'a/T-3', status: 'in_progress', via },
      { id: 'a/T-6', status: 'failed', via }, { id: 'a/T-7', status: 'deferred', via },
    ],
    openChildren: [],
    at: { file: FILE },
  }]);
  assert.match(run(root).out, /T-1, status: pending\n.*T-1, deps: remove a\/T-2, a\/T-3, a\/T-6, a\/T-7$/m);
});

test('so does a completed task with an open one inside it', t => {
  const root = project(t, [
    'id: T-1, status: completed', 'id: T-2, status: pending, parent: T-1', 'id: T-3, status: completed, parent: T-1',
    'id: T-4, status: deferred, parent: T-1', 'id: T-5, status: cancelled, parent: T-1',
  ]);
  const via = [{ provider: 'diarium', at: { file: FILE } }];
  assert.deepEqual(JSON.parse(run(root, '--json').out).disagreements[0].openChildren, [
    { id: 'a/T-2', status: 'pending', via }, { id: 'a/T-4', status: 'deferred', via },
  ]);
  const { out } = run(root);
  assert.match(out, /^ {4}but contains a\/T-2, which is pending\n {4}but contains a\/T-4, which is deferred\n {4}If it is not done: .*\n {4}If it is done without: {4}a\/T-2, a\/T-4, status: cancelled, or remove its parent\n\n/m);
  assert.doesNotMatch(out, /did not need them/);
});

test('only what holds a task back in ready is held against a completed one', async () => {
  for (const type of VALID_TYPES) {
    for (const relation of /** @type {const} */ (['depends-on', 'contains'])) {
      /**
       * @param {'pending'|'completed'} status
       * @returns {ReturnType<typeof loadProject>}
       */
      const load = status => loadProject({
        root: tmpdir(),
        only: [{
          name: 'work',
          readSnapshot: async () => parseSnapshot({
            protocol: 1,
            provider: 'work',
            scope: 'work',
            facts: [
              { kind: 'declaration', entity: 'task', key: { namespace: 'a', id: 'A' }, payload: { status, type: 'task' }, at: { file: 'w' } },
              { kind: 'declaration', entity: 'task', key: { namespace: 'a', id: 'B' }, payload: { status: 'pending', type }, at: { file: 'w' } },
              { kind: 'relation', relation, from: { namespace: 'a', id: 'A' }, to: { namespace: 'a', id: 'B' }, at: { file: 'w' } },
            ],
            diagnostics: [],
            coverage: [{ scope: 'work', claim: 'all', state: 'complete' }],
          }),
        }],
      });
      const held = !computeReady(await load('pending')).ready.some(({ id }) => id === 'a/A');
      assert.equal(reconcileProject(await load('completed')).disagreements.length === 1, held, `${relation} ${type}`);
      assert.equal(held, relation === 'depends-on' || type === 'task');
    }
  }
});

test('having compared nothing is never called agreement', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const { code, out } = run(root);
  assert.equal(code, 0);
  assert.match(out, /^No additional evidence was compared/);
  assert.doesNotMatch(out, /Nothing disagrees/);
  assert.equal(run(root, '--strict').code, 2);
});

test('partial evidence is said, and is not enough for --strict', t => {
  const root = project(t, ['id: T-1, status: pending'], 'first');
  git('-C', root, 'commit', '--quiet', '--allow-empty', '-m', 'second');
  const shallow = join(root, 'shallow');
  git('clone', '--quiet', '--depth=1', `file://${root}`, shallow);
  assert.equal(run(root, '--extension', 'git', '--strict').code, 0);
  const { code, out } = run(shallow, '--extension', 'git', '--strict');
  assert.equal(code, 2);
  assert.doesNotMatch(out, /Nothing disagrees/);
  assert.match(out, /^Compared with: git\nIncomplete \(partial\)/m);
});

test('an extension that fails is an error, beside what core could still find', t => {
  const root = project(t, ['id: T-1, status: completed, deps: [T-2]', 'id: T-2, status: pending']);
  breakHistory(root);
  const { code, out } = run(root, '--extension', 'git');
  assert.equal(code, 1, out);
  assert.match(out, /^Disagrees \(1\)$/m);
  assert.match(out, /^git unavailable — /m);
});

test('strict mode preserves operational failures and their codes alongside partial results', t => {
  const root = project(t, ['id: T-1, status: pending']);
  breakHistory(root);
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check the draft\n\n[Missing](other/ROADMAP.md)\n');

  for (const command of ['ready', 'reconcile']) {
    const { status, stdout } = spawnSync(process.execPath, [
      CLI, command, '--root', root, '--extension', 'git', '--strict', '--json',
    ], { encoding: 'utf8' });
    const answer = JSON.parse(stdout);
    assert.equal(status, 1, command);
    const [failure] = command === 'ready' ? answer.contributions : answer.unavailable;
    assert.equal(failure.name, 'git');
    assert.equal(failure.code, 'EGIT');
    assert.match(failure.error, /Cannot read the Git history/);
    assert.ok(answer.warnings.length, 'the missing roadmap must still be reported');
    if (command === 'ready') assert.equal(answer.ready[0].id, 'a/T-1');
  }
});

test('the library and CLI account for missing task sources as well as missing evidence', async t => {
  const root = project(t, ['id: T-1, status: pending']);
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check the draft\n\n[Missing](other/ROADMAP.md)\n');
  const read = () => loadProject({ root, extensions: ['git'] });
  const result = reconcileProject(await read());
  assert.deepEqual(result.compared, ['git']);
  assert.ok(result.coverage.some(({ state }) => state === 'partial'));
  assert.ok(result.warnings.some(message => message.includes('other/ROADMAP.md')));
  assert.equal(result.disagreements[0]?.id, 'a/T-1');
  const { code, out } = run(root, '--extension', 'git', '--strict', '--json');
  assert.equal(code, 2);
  assert.deepEqual(JSON.parse(out), {
    disagreements: result.disagreements,
    settled: result.settled,
    unmerged: result.unmerged,
    compared: result.compared,
    graphTaskCount: 1,
    warnings: result.warnings,
    coverage: result.coverage,
  });

  breakHistory(root);
  const failed = reconcileProject(await read());
  assert.deepEqual(failed.compared, []);
  assert.equal(failed.unavailable[0]?.code, 'EGIT');
  assert.deepEqual(JSON.parse(run(root, '--extension', 'git', '--json').out).unavailable, failed.unavailable);
});

test('suggested answers distinguish commits that share the usual ten digits', t => {
  const root = project(t, ["id: T-1, status: pending, answered: ['abcdef1234 still open']"]);
  const dir = join(root, 'node_modules', 'diarie-claims');
  const first = 'abcdef1234' + '1'.repeat(30);
  const second = 'abcdef1234' + '2'.repeat(30);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'diarie-claims', type: 'module', exports: './index.js' }));
  writeFileSync(join(dir, 'index.js'), `export default {
    name: 'claims',
    async contribute () {
      return {
        observations: ['${first}', '${second}'].map(revision => ({
          kind: 'observation', role: 'evidence', nativeId: revision,
          at: { revision }, about: { namespace: 'a', id: 'T-1' },
          payload: { title: 'Closes T-1', claim: 'completes' },
        })),
        coverage: [{ scope: 'log', claim: 'all', state: 'complete' }],
      };
    },
  };`);
  const { code, out } = run(root, '--extension', 'claims', '--strict');
  assert.equal(code, 2, out);
  assert.match(out, /answer matches several commits.*abcdef1234 still open/);
  assert.ok(out.includes(`'${first} <what is left>'`), out);
  assert.ok(out.includes(`'${second} <what is left>'`), out);
  const file = join(root, FILE);
  const original = readFileSync(file, 'utf8');
  writeFileSync(file, original.replace('abcdef1234', first));
  const next = run(root, '--extension', 'claims', '--strict');
  assert.equal(next.code, 2);
  assert.ok(next.out.includes(`add to answered: ['${second} <what is left>']`), next.out);
  writeFileSync(file, original.replace('abcdef1234 still open', `${first} first', '${second} second`));
  assert.equal(run(root, '--extension', 'claims', '--strict').code, 0);
});

/**
 * @param {string} root
 * @param {string} provider
 * @param {unknown[]} facts
 */
function installSource (root, provider, facts) {
  const name = `diarie-${provider}`;
  const dir = join(root, 'node_modules', name);
  mkdirSync(dir, { recursive: true });
  const snapshot = parseSnapshot({
    protocol: 1,
    provider,
    scope: provider,
    facts,
    diagnostics: [],
    coverage: [{ scope: provider, claim: 'all', state: 'complete' }],
  });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, type: 'module', exports: './index.js' }));
  writeFileSync(join(dir, 'index.js'), `export default {
    name: ${JSON.stringify(provider)},
    async readSnapshot () { return ${JSON.stringify(snapshot)}; },
  };`);
}

test('file declarations keep both key components and only get edits for their own format', t => {
  const root = project(t, ['id: T-1, status: pending']);
  const file = 'notes.md';
  writeFileSync(join(root, file), '# Work\nA/B is pending\nC is done\nC still depends on A/B\n');
  const first = { namespace: 'org/team', id: 'A/B' };
  const last = { namespace: 'org/team', id: 'C' };
  const at = (/** @type {number} */ line) => ({ file, unit: 'line', start: line, end: line });
  installSource(root, 'notes', [
    { kind: 'declaration', entity: 'task', key: first, payload: { type: 'task', status: 'pending' }, at: at(2) },
    { kind: 'declaration', entity: 'task', key: last, payload: { type: 'task', status: 'completed' }, at: at(3) },
    { kind: 'relation', relation: 'depends-on', from: last, to: first, at: at(4) },
    {
      kind: 'observation',
      role: 'checklist',
      nativeId: 'item',
      about: first,
      payload: { title: 'Done', checked: true, headings: [], issueRefs: [], links: [] },
      at: at(3),
    },
  ]);
  const { code, out } = run(root, '--extension', 'notes');
  assert.equal(code, 0, out);
  assert.match(out, /See notes\.md:2, A\/B$/m);
  assert.match(out, /See notes\.md:3, C$/m);
  assert.match(out, /depends on org\/team\/A\/B.*notes\.md:4/);
  assert.doesNotMatch(out, /status:|deps:|answered:/);
  const { disagreements } = JSON.parse(run(root, '--extension', 'notes', '--json').out);
  assert.deepEqual(disagreements[0].key, { namespace: 'org/team', id: 'A/B' });
  assert.equal(disagreements[0].provider, 'notes');
});

test('relations from another source are traced back to that source, never to a YAML field', t => {
  const root = project(t, ['id: T-1, status: completed', 'id: T-2, status: pending']);
  writeFileSync(join(root, 'links.md'), 'T-1 depends on T-2 and contains T-3\n');
  const from = { namespace: 'a', id: 'T-1' };
  const child = { namespace: 'links', id: 'T-3' };
  const at = { file: 'links.md', unit: 'line', start: 1, end: 1 };
  installSource(root, 'links', [
    { kind: 'declaration', entity: 'task', key: child, payload: { type: 'task', status: 'pending' }, at },
    { kind: 'relation', relation: 'depends-on', from, to: { namespace: 'a', id: 'T-2' }, at },
    { kind: 'relation', relation: 'contains', from, to: child, at },
  ]);
  const { code, out } = run(root, '--extension', 'links');
  assert.equal(code, 0, out);
  assert.match(out, /depends on a\/T-2.*links\.md:1/);
  assert.match(out, /contains links\/T-3.*links\.md:1/);
  assert.match(out, /T-1, status: pending/);
  assert.doesNotMatch(out, /deps: remove|status: cancelled/);
  const { disagreements } = JSON.parse(run(root, '--extension', 'links', '--json').out);
  const via = [{ provider: 'links', at: { file: 'links.md', line: 1 } }];
  assert.deepEqual(disagreements[0].waitsFor[0].via, via);
  assert.deepEqual(disagreements[0].openChildren[0].via, via);
});

test('reading evidence without a graph cannot establish agreement on checklist items', async t => {
  const root = project(t, ['id: T-1, status: pending']);
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] T-1\n');
  const result = reconcileProject(await loadProject({ root, only: ['roadmap', 'git'] }));
  assert.deepEqual(result.compared, []);
  assert.equal(result.graphTaskCount, undefined);
  const flags = ['--only', 'roadmap', '--only', 'git'];
  const { code, out } = run(root, ...flags);
  assert.equal(code, 0);
  assert.match(out, /No task graph.*ready/);
  assert.doesNotMatch(out, /Nothing disagrees/);
  const strict = run(root, ...flags, '--strict', '--json');
  assert.equal(strict.code, 2);
  assert.deepEqual(JSON.parse(strict.out).compared, []);
  assert.deepEqual(JSON.parse(strict.out).messages, result.messages);
  assert.equal(Object.hasOwn(JSON.parse(strict.out), 'graphTaskCount'), false);
  assert.deepEqual(JSON.parse(strict.out).coverage, result.coverage);
  assert.ok(result.coverage.some(({ claim }) => claim.includes('commits')));
});

test('a successfully read empty graph is distinct from a missing graph', async t => {
  const root = project(t, []);
  writeFileSync(join(root, FILE), 'tasks: []\n');
  const result = reconcileProject(await loadProject({ root, extensions: ['git'] }));
  assert.equal(result.graphTaskCount, 0);
  assert.deepEqual(result.compared, ['git']);
  const { code, out } = run(root, '--extension', 'git', '--strict');
  assert.equal(code, 0);
  assert.match(out, /No graph tasks/);
  assert.doesNotMatch(out, /Nothing disagrees/);
});
