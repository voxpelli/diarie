import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { parseSnapshot } from 'diarie/extensions';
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
 * @param {Partial<ExtensionContext>} context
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
  }), /two reads .* differ/);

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
  assert.equal(await problems({ readSnapshot: undefined }), 'has neither readSnapshot() nor contribute()');
});

test('settings are parsed as they are for a project', async () => {
  assert.deepEqual(await checkExtension(roadmap, { root, settings: { files: ['ROADMAP.md'] } }), []);
  const invalid = await checkExtension(roadmap, { root, settings: { file: 'ROADMAP.md' } });
  assert.match(invalid.join('\n'), /^parseSettings\(\):/);
  const unsupported = await checkExtension(good, { root, settings: {} });
  assert.match(unsupported.join('\n'), /takes no settings/);
});
