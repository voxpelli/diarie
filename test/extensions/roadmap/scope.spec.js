import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import {
  computeStats, howProject, lintProject, loadProject,
} from 'diarie';

/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
const file = join('app', 'ROADMAP.md');

/**
 * Like pi-scratchpad, a package refers back to the monorepo. The monorepo
 * links to other packages and back again.
 *
 * @param {TestContext} t
 * @returns {string}
 */
function monorepo (t) {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-scope-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, 'app'));
  writeFileSync(join(root, file), '- [ ] Review [shared work](../ROADMAP.md#shared)\n');
  writeFileSync(join(root, 'ROADMAP.md'), '# Shared\n\n- [ ] Ship\n\n[App](app/ROADMAP.md)\n\n[Other](other/ROADMAP.md)\n');
  return root;
}

test('limiting the read to selected files keeps navigation without importing the rest of the monorepo', async t => {
  const root = monorepo(t);
  const scope = { files: [file], followLinks: false };
  writeFileSync(join(root, 'diarie.config.json'), JSON.stringify({ extensions: [['roadmap', scope]] }));
  const project = await loadProject({ root });
  assert.equal(computeStats(project).checklist?.total, 1);
  assert.deepEqual(project.items[0]?.links, ['../ROADMAP.md#shared']);
  assert.ok(project.snapshots[0]?.facts.some(fact => fact.kind === 'relation' && fact.relation === 'links-to'));
  assert.equal(project.coverage[0]?.state, 'complete');
  assert.match(project.coverage[0]?.claim ?? '', /selected files only/);
  const { extensions } = await howProject({ root });
  assert.deepEqual(extensions[0]?.guidance?.files, [file]);
  assert.match(extensions[0]?.guidance?.covers.join('\n') ?? '', /followLinks/);

  const run = spawnSync(process.execPath, [cli, 'ready', '--only', 'roadmap', '--strict', '--json', '--root', root], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.deepEqual(JSON.parse(run.stdout).items, project.items);

  // A positional file supplies fresh settings. Following links is still the default.
  const linked = await loadProject({ root, files: [file] });
  assert.equal(computeStats(linked).checklist?.total, 2);
  assert.equal(linked.coverage[0]?.state, 'partial');
  const explicit = await loadProject({ root, only: [['roadmap', { ...scope, followLinks: true }]] });
  assert.deepEqual(explicit.items, linked.items);
  assert.deepEqual(explicit.coverage, linked.coverage);
});

test('named files stay required and validated, including when a link points at one', async t => {
  const root = monorepo(t);
  const read = (/** @type {string[]} */ files) => loadProject({ root, only: [['roadmap', { files, followLinks: false }]] });
  const result = await read(['ROADMAP.md', file]);
  assert.deepEqual(result.items.map(item => item.source.file), ['ROADMAP.md', file]);
  assert.equal(result.coverage[0]?.state, 'complete');
  await assert.rejects(read([file, 'missing.md']), { code: 'ENOSOURCE' });
  await assert.rejects(read(['../ROADMAP.md']), { code: 'ECONFIG' });
  await assert.rejects(loadProject({ root, only: [['roadmap', { files: [file], followLinks: 'false' }]] }), { code: 'ECONFIG' });
  writeFileSync(join(root, file), '- [ ] [](#empty)\n');
  const { errors } = await lintProject({ root, only: [['roadmap', { files: [file], followLinks: false }]] });
  assert.ok(errors.some(message => message.includes('empty checkbox')));
});
