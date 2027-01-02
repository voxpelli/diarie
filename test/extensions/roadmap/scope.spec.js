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

test('how points out another filename in a roadmap column without widening the read', async t => {
  const root = monorepo(t);
  const plan = join('app', 'Tracking File.md');
  writeFileSync(join(root, plan), '- [ ] Check the archive\n');
  writeFileSync(join(root, 'Notes.md'), '- [ ] Other\n');
  writeFileSync(join(root, 'ROADMAP.md'), [
    '| Notes | Plans | External |',
    '| --- | --- | --- |',
    '| [Notes](Notes.md) | [App](app/ROADMAP.md) | [Outside](https://example.org/ROADMAP.md) |',
    '| | [**Tool**][plan] | [Notes](Notes.md) |',
    '| | [Alias](app/Tracking%20File.md) | |',
    '| | See [notes](Notes.md) | |',
    '| | [Missing](absent.md) | |',
    '',
    '[plan]: app/Tracking%20File.md#todo',
  ].join('\n'));
  const { extensions: [entry] } = await howProject({ root });
  assert.deepEqual(entry?.guidance?.files, ['ROADMAP.md', file]);
  assert.deepEqual(entry?.guidance?.limitations, [
    {
      description: `a file listed alongside roadmaps, ${plan}. Name it explicitly to include it.`,
      locations: [{ file: 'ROADMAP.md', line: 4 }],
    },
    { description: 'tables', locations: [{ file: 'ROADMAP.md', line: 1 }] },
  ]);
  const project = await loadProject({ root });
  assert.equal(project.items.length, 1);
  assert.equal(project.snapshots[0]?.coverage[0]?.state, 'complete');
  const files = ['ROADMAP.md', plan];
  const expanded = await loadProject({ root, files });
  assert.equal(expanded.items.length, 2);
  const selected = await howProject({ root, files });
  const limited = await howProject({ root, only: [['roadmap', { files: ['ROADMAP.md'], followLinks: false }]] });
  for (const { extensions: [selection] } of [selected, limited]) {
    assert.deepEqual(selection?.guidance?.limitations.map(item => item.description), ['tables']);
  }
});

test('unreadable text stops a selected read and makes a linked read partial', async t => {
  const root = monorepo(t);
  writeFileSync(join(root, 'ROADMAP.md'), '\uFEFF- [ ] Ship �\n\n[App](app/ROADMAP.md)\n');
  for (const bytes of [Buffer.from('\uFEFF- [ ] Lost', 'utf16le'), Buffer.from('- [ ] Lost', 'utf16le'), Buffer.from([0xC3])]) {
    writeFileSync(join(root, file), bytes);
    const project = await loadProject({ root });
    assert.deepEqual(project.items.map(item => item.title), ['Ship �']);
    assert.equal(project.coverage[0]?.state, 'partial');
    assert.match(project.warnings.join(' '), /UTF-8/);
    const lint = await lintProject({ root });
    const how = await howProject({ root });
    assert.ok(lint.incomplete?.length);
    assert.ok(how.extensions[0]?.guidance?.limitations.some(item => item.effect === 'omitted'));
    for (const read of [loadProject, lintProject, howProject]) {
      await assert.rejects(read({ root, files: [file] }), { code: 'EREAD', message: /UTF-8/ });
    }
  }
  for (const args of [['ready', '--strict'], ['validate']]) {
    const run = spawnSync(process.execPath, [cli, ...args, '--json', '--root', root], { encoding: 'utf8' });
    assert.equal(run.status, 2, run.stdout);
    assert.match(run.stdout, /UTF-8/);
  }
  writeFileSync(join(root, 'diarie.config.json'), Buffer.from('{"extensions":[["roadmap",{"files":["café.md"]}]]}', 'latin1'));
  await assert.rejects(loadProject({ root }), { code: 'ECONFIG', message: /UTF-8/ });
});

test('a return link to an explicitly read external roadmap loses no coverage in either order', async t => {
  const parent = monorepo(t);
  const root = join(parent, 'app');
  const shared = join('..', 'ROADMAP.md');
  writeFileSync(join(parent, 'ROADMAP.md'), '- [ ] Shared\n\n[App](app/ROADMAP.md)\n');
  for (const files of [[shared], [shared, 'ROADMAP.md'], ['ROADMAP.md', shared]]) {
    const project = await loadProject({ root, files });
    assert.equal(project.items.length, 2);
    assert.deepEqual(project.warnings, []);
    assert.equal(project.coverage[0]?.state, 'complete');
    const live = await howProject({ root, files, coverage: true });
    assert.equal(live.warnings, undefined);
    assert.deepEqual(live.extensions[0]?.guidance?.limitations, []);
    assert.deepEqual(live.extensions[0]?.coverage, project.coverage);
  }

  // Explicit consent is limited to the named file, even when another
  // outside roadmap exists right beside it.
  mkdirSync(join(parent, 'other'));
  writeFileSync(join(parent, 'other', 'ROADMAP.md'), '- [ ] Unselected\n');
  writeFileSync(join(parent, 'ROADMAP.md'), '- [ ] Shared\n\n[App](app/ROADMAP.md)\n\n[Other](other/ROADMAP.md)\n');
  const partial = await loadProject({ root, files: [shared] });
  assert.equal(partial.items.length, 2);
  assert.equal(partial.coverage[0]?.state, 'partial');
  assert.equal(partial.warnings.length, 1);
  assert.match(partial.warnings[0] ?? '', /other\/ROADMAP\.md.*outside the project/);
});
