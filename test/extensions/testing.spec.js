import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { loadProject } from 'diarie';
import { factNamespace, nativeId, parseSnapshot } from 'diarie/extensions';
import { checkExtension } from 'diarie/extensions/testing';

import diarium from '../../lib/extensions/diarium/index.js';
import { TRACKER_DIRS } from '../../lib/extensions/diarium/schema.js';
import helloWorld from '../../lib/extensions/hello-world/index.js';
import roadmap from '../../lib/extensions/roadmap/index.js';

/** @import { ExtensionContext, ExtensionPlugin } from 'diarie/extensions' */

const root = mkdtempSync(join(tmpdir(), 'diarie-testing-'));
after(() => rmSync(root, { force: true, recursive: true }));
mkdirSync(join(root, TRACKER_DIRS[0], 'tasks'), { recursive: true });
writeFileSync(join(root, 'ROADMAP.md'), '# Plan\n\n- [ ] One #1\n- [x] Two\n');
writeFileSync(join(root, TRACKER_DIRS[0], 'tasks', 'tasks-a.yml'), 'tasks:\n  - {id: A, title: One, status: pending, type: task, deps: [B]}\n');

test('the built-in extensions keep to the contract', async () => {
  assert.deepEqual(await checkExtension(roadmap, { root }), []);
  assert.deepEqual(await checkExtension(diarium, { root }), []);
  assert.deepEqual(await checkExtension(helloWorld, { root }), []);
});

/**
 * @param {Partial<ExtensionContext<unknown>>} context
 * @returns {ReturnType<typeof parseSnapshot>}
 */
function empty (context) {
  if (context.root?.endsWith('no-such-directory')) throw new Error('missing');
  return parseSnapshot({
    protocol: 1, provider: 'odd', scope: 'odd', facts: [], diagnostics: [], coverage: [{ scope: 'odd', claim: 'all', state: 'complete' }],
  });
}

/** @type {ExtensionPlugin} */
const good = { name: 'odd', readSnapshot: async context => empty(context) };

/**
 * @param {object} overrides
 * @returns {Promise<string>}
 */
async function problems (overrides) {
  const found = await checkExtension({ ...good, ...overrides }, { root, abortTimeout: 50 });
  return found.join('\n');
}

test('conformance and loading reject malformed dependencies before resolving them', async () => {
  const sparse = ['roadmap'];
  sparse.length = 2;
  for (const dependencies of ['roadmap', [42], ['../bad'], ['roadmap', '@bad/../path'], sparse, {}]) {
    const malformed = { dependencies };
    assert.match(await problems(malformed), /dependencies/);
    await assert.rejects(loadProject({
      root,
      // @ts-expect-error A JavaScript extension can supply malformed dependencies.
      only: [{ ...good, ...malformed }],
    }), /dependencies/);
  }
  assert.equal(await problems({ dependencies: ['roadmap', '@scope', '@scope/other', 'diarie-work'] }), '');
});

test('a direct self-dependency fails before contributing, including through a package alias', async () => {
  let calls = 0;
  for (const [name, dependency] of /** @type {const} */ ([
    ['foo', 'foo'], ['foo', 'diarie-foo'], ['diarie-foo', 'foo'],
    ['@team', '@team/diarie'], ['@team/diarie', '@team'], ['@team/tool', '@team/tool'],
    ['roadmap', 'roadmap'], ['diarium', 'diarium'], ['hello-world', 'hello-world'],
  ])) {
    const extension = {
      name,
      dependencies: [dependency],
      async contribute () {
        calls++;
        return { messages: ['hit'] };
      },
    };
    const issue = `dependencies: "${name}" cannot depend on itself as "${dependency}"`;
    assert.deepEqual(await checkExtension(extension, { root }), [issue]);
    await assert.rejects(loadProject({ root, only: [extension] }), { code: 'ECONFIG', message: /dependencies: .*cannot depend on itself/ });
  }
  assert.equal(calls, 0);
});

test('a package can depend on the built-in roadmap but cannot claim its name', async () => {
  const companion = { name: 'diarie-roadmap', dependencies: ['roadmap'], contribute: async () => ({}) };
  assert.deepEqual(await checkExtension(companion, { root }), []);
  const project = await loadProject({ root, only: [companion] });
  assert.equal(project.items.length, 2);
  assert.deepEqual(project.contributions.map(entry => entry.name), ['diarie-roadmap']);

  const dir = join(root, 'node_modules', 'diarie-roadmap');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"name":"diarie-roadmap","type":"module","exports":"./index.js"}');
  writeFileSync(join(dir, 'index.js'), 'export default { name: "roadmap", contribute: async () => ({}) };');
  await assert.rejects(loadProject({ root, only: ['roadmap', 'diarie-roadmap'] }), {
    code: 'ECONFIG', message: /diarie-roadmap calls itself "roadmap"/,
  });
});

test('the check names each way to break the contract', async () => {
  assert.equal(await problems({}), '');
  assert.match(await problems({ name: '../odd' }), /^name:/);
  assert.match(await problems({ url: 'nowhere' }), /^displayName, description or url:/);
  assert.match(await problems({ readSnapshot: async () => ({}) }), /^readSnapshot\(\):/);
  assert.match(await problems({ how: () => 'hi' }), /^how\(\):/);
  assert.match(await problems({ readSnapshot: async () => empty({}) }), /does not exist/);

  assert.match(await problems({
    readSnapshot: async (/** @type {ExtensionContext} */ context) => ({
      ...empty(context),
      facts: [{ kind: 'declaration', entity: 'task', key: { namespace: 'n', id: 'A' }, payload: {}, at: { file: 'lost.yml' } }],
    }),
  }), /names the file lost\.yml/);

  let reads = 0;
  assert.match(await problems({
    readSnapshot: async (/** @type {ExtensionContext} */ context) => ({ ...empty(context), scope: String(reads++) }),
  }), /readSnapshot.*two answers .* differ/);

  assert.match(await problems({
    lintSnapshot: async () => ({
      ...empty({}),
      facts: [{
        kind: 'declaration', entity: 'task', key: { namespace: 'n', id: 'A' }, payload: {}, at: { file: 'a' },
      }],
    }),
  }), /lintSnapshot\(\): states other facts/);

  let calls = 0;
  const hangsLater = async () => {
    calls++;
    return calls < 3 ? {} : new Promise(() => {});
  };
  assert.match(await problems({ contribute: hangsLater }), /contribute\(\): keeps running/);
  assert.match(await problems({ contribute: async () => ({ error: 'spoofed' }) }), /^contribute\(\):/);
  assert.match(await problems({ contribute: async () => ({}), lintTasks: () => 'fine' }), /^lintTasks\(\):/);
  assert.match(await problems({ readSnapshot: undefined, contribute: async () => ({}), lintSnapshot: empty }), /lintSnapshot.*readSnapshot/);
  assert.match(await problems({ lintTasks: false }), /lintTasks must be a function/);
  assert.equal(await problems({ readSnapshot: undefined }), 'expected readSnapshot(), contribute() or lintTasks()');
});

test('settings are parsed as they are for a project', async () => {
  assert.deepEqual(await checkExtension(roadmap, { root, settings: { files: ['ROADMAP.md'] } }), []);
  const invalid = await checkExtension(roadmap, { root, settings: { file: 'ROADMAP.md' } });
  assert.match(invalid.join('\n'), /^parseSettings\(\):/);
  const unsupported = await checkExtension(good, { root, settings: {} });
  assert.match(unsupported.join('\n'), /takes no settings/);
});

test('the conformance check stops waiting for stalled hooks, including setup and missing projects', { timeout: 5000 }, async () => {
  /** @type {AbortSignal[]} */
  const signals = [];
  /**
   * @param {AbortSignal|undefined} signal
   * @returns {Promise<never>}
   */
  const stall = signal => {
    if (signal) signals.push(signal);
    return new Promise(() => {});
  };
  for (const hook of ['parseSettings', 'readSnapshot', 'lintSnapshot', 'contribute', 'how', 'lintTasks', 'missing']) {
    signals.length = 0;
    /** @type {ExtensionPlugin<unknown>} */
    const extension = {
      name: 'slow',
      parseSettings: (value, { signal }) => hook === 'parseSettings' ? stall(signal) : value,
      readSnapshot: async context => hook === 'readSnapshot' || (hook === 'missing' && context.root !== root)
        ? stall(context.signal)
        : empty(context),
      lintSnapshot: async context => hook === 'lintSnapshot' ? stall(context.signal) : empty(context),
      contribute: async ({ signal }) => hook === 'contribute' ? stall(signal) : {},
      how: ({ signal }) => hook === 'how' ? stall(signal) : { covers: ['project'], limitations: [] },
      lintTasks: ({ signal }) => hook === 'lintTasks' ? stall(signal) : { errors: [], warnings: [], notices: [], fileCount: 0 },
    };
    const errors = await checkExtension(extension, { root, settings: {}, timeout: 20, abortTimeout: 20 });
    assert.ok(errors.some(message => message.includes('no answer within 20 ms')), hook);
    assert.ok(signals.length > 0 && signals.every(signal => signal.aborted), hook);
  }
});

test('built-in readers stop on abort without returning a partial snapshot or a missing-file warning', async () => {
  const controller = new AbortController();
  const context = { root, signal: controller.signal };
  const reads = [
    roadmap.parseSettings({ files: ['ROADMAP.md'] }, context),
    roadmap.readSnapshot(context),
    roadmap.lintSnapshot(context),
    roadmap.how(context),
    diarium.readSnapshot(context),
    diarium.lintSnapshot(context),
  ];
  const reason = new Error('stop reading');
  controller.abort(reason);
  await Promise.all(reads.map(async read => assert.rejects(read, err => err === reason)));
});

test('the conformance check gives a dual-role extension its own frozen snapshot', async () => {
  /** @type {ExtensionPlugin<{files:string[]}>} */
  const both = {
    ...roadmap,
    async contribute ({ facts, items, snapshot }) {
      assert.ok(snapshot && Object.isFrozen(snapshot.facts));
      assert.equal(snapshot.provider, 'markdown');
      assert.equal(facts[0], snapshot.facts[0]);
      assert.equal(items.length, 2);
      return { messages: [snapshot.scope] };
    },
  };
  assert.deepEqual(await checkExtension(both, { root }), []);
});

test('the conformance check verifies evidence against the actual structured keys', async () => {
  const about = { namespace: factNamespace('repo/a'), id: 'B' };
  /** @type {ExtensionPlugin<unknown>} */
  const witness = {
    name: 'witness',
    async contribute () {
      return {
        observations: [{
          kind: 'observation',
          role: 'evidence',
          nativeId: nativeId('commit'),
          about,
          at: { revision: 'abcdef1' },
          payload: { title: 'Done', claim: 'completes' },
        }],
        coverage: [{ scope: 'log', claim: 'all', state: 'complete' }],
      };
    },
  };
  const declared = {
    kind: /** @type {const} */ ('declaration'),
    entity: /** @type {const} */ ('task'),
    key: about,
    payload: {},
    at: { file: 'ROADMAP.md' },
  };
  const other = { ...declared, key: { namespace: factNamespace('repo'), id: 'a/B' } };
  for (const facts of [[], [other]]) {
    const errors = await checkExtension(witness, { root, facts });
    assert.match(errors.join('\n'), /contribute\(\).*repo\/a\/B.*no extension declares/);
  }
  assert.deepEqual(await checkExtension(witness, { root, facts: [declared] }), []);
  const missing = await checkExtension({
    ...witness,
    async contribute (context) {
      const result = await witness.contribute?.(context);
      return {
        ...result,
        observations: result?.observations?.map(entry => ({ ...entry, at: { file: 'missing-evidence.js' } })),
      };
    },
  }, { root, facts: [declared] });
  assert.match(missing.join(' '), /contribute\(\).*missing-evidence\.js/);
  const both = {
    ...witness,
    readSnapshot: async (/** @type {ExtensionContext} */ context) => ({ ...empty(context), facts: [declared] }),
  };
  assert.deepEqual(await checkExtension(both, { root }), []);
});

test('conformance supplies validation data to rules and keeps the lint snapshot distinct', async () => {
  let checked = false;
  const report = { errors: [], warnings: [], notices: [], fileCount: 0 };
  assert.deepEqual(await checkExtension({
    ...good,
    async lintSnapshot (context) {
      return { ...empty(context), metadata: { local: 'validation' } };
    },
    lintTasks ({ facts, items, snapshot, tasks }) {
      assert.equal(snapshot?.metadata?.['local'], 'validation');
      assert.ok([facts, items, snapshot, tasks].every(value => value && Object.isFrozen(value)));
      checked = true;
      return report;
    },
  }, { root }), []);
  assert.ok(checked);
  const items = [{ title: 'Mac', checked: false, headings: [], issueRefs: [], links: [], source: { file: 'ROADMAP.md' } }];
  assert.deepEqual(await checkExtension({
    name: 'check-review',
    lintTasks (context) {
      assert.equal(context.snapshot, undefined);
      assert.deepEqual(context.items, items);
      assert.ok(Object.isFrozen(context.items[0]));
      return report;
    },
  }, { root, items }), []);
  assert.ok(!Object.isFrozen(items[0]));
});

test('conformance catches changing answers and abandoned checks outside the main read', async () => {
  const report = { errors: ['initial'], warnings: [], notices: [], fileCount: 0 };
  let calls = 0;
  const rule = {
    name: 'review',
    lintTasks () {
      calls++;
      if (calls > 2) return new Promise(() => {});
      report.errors[0] = String(calls);
      return report;
    },
  };
  const faults = await problems({ ...rule, readSnapshot: undefined });
  assert.match(faults, /lintTasks\(\): two answers .* differ/);
  assert.match(faults, /lintTasks\(\): keeps running/);
  const two = await problems({
    how: () => ({ covers: [String(calls++)], limitations: [] }),
    lintSnapshot: async () => ({ ...empty({}), metadata: { count: calls++ } }),
  });
  assert.match(two, /how\(\): two answers .* differ/);
  assert.match(two, /lintSnapshot\(\): two answers .* differ/);
});

test('the conformance check detects overstated or inconsistent coverage', async () => {
  const accurate = await checkExtension(good, { root, expectedCoverage: ['complete'] });
  assert.deepEqual(accurate, []);
  const overstated = await checkExtension(good, { root, expectedCoverage: ['partial'] });
  assert.match(overstated.join(' '), /expected coverage partial, got complete/);
  const mismatch = await problems({
    lintSnapshot: async () => ({
      ...empty({}),
      coverage: [{ scope: 'odd', claim: 'all', state: 'unknown', reason: 'last page missing' }],
    }),
  });
  assert.match(mismatch, /different coverage/);
});

test('all hooks report missing files and directories passed as files', async () => {
  const found = await problems({
    how: () => ({
      covers: [],
      files: ['missing.md', 'missing.md', '.', 'ROADMAP.md'],
      limitations: [{ description: 'example', locations: [{ file: 'example.md', line: 1 }] }],
    }),
    async contribute () {
      return {
        reminders: [{ id: 1, title: 'Review', term: 'TODO', condition: 'today', source: { file: 'todo.js', line: 1 } }],
      };
    },
    lintSnapshot: async () => ({
      ...empty({}),
      diagnostics: [{ code: 'example', severity: 'warning', message: 'problem', at: { file: 'source.md' } }],
    }),
    lintTasks: () => ({
      errors: [], warnings: [], notices: [], fileCount: 1, excerpts: [{ file: 'excerpt.md', line: 1, column: 1, text: 'Example' }],
    }),
  });
  assert.match(found, /how\(\).*missing\.md/);
  assert.equal(found.split('missing.md').length, 2);
  assert.match(found, /how\(\).*file \.,/);
  assert.match(found, /how\(\).*example\.md/);
  assert.match(found, /contribute\(\).*todo\.js/);
  assert.match(found, /lintSnapshot\(\).*source\.md/);
  assert.match(found, /lintTasks\(\).*excerpt\.md/);
  assert.doesNotMatch(found, /ROADMAP\.md/);
});
