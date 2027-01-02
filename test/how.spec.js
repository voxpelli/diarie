import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { computeReady, howProject, loadProject } from 'diarie';
import { parseSnapshot } from 'diarie/extensions';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';

/** @import { HowLimitation } from 'diarie/extensions' */
/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

/**
 * @param {TestContext} t
 * @param {string} markdown
 * @returns {string}
 */
function setup (t, markdown) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-how-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), markdown);
  return root;
}

test('how reports no Markdown gaps for checklist-only roadmaps and their navigation', async t => {
  const root = setup(t, '# Work\n\n- [ ] Open\n- [x] Done\n\n- [Child](nested/ROADMAP.md)\n');
  mkdirSync(join(root, 'nested'));
  writeFileSync(join(root, 'nested', 'ROADMAP.md'), '# Nested\n\n- [ ] Another task\n');
  const { extensions } = await howProject({ root, extensions: [] });
  assert.deepEqual(extensions[0]?.guidance?.files, ['ROADMAP.md', join('nested', 'ROADMAP.md')]);
  assert.deepEqual(extensions[0]?.guidance?.limitations, []);
});

test('how cites actual omissions in a mixed-format roadmap', async t => {
  const root = setup(t, [
    '# Roadmap',
    '',
    'The release depends on manual verification.',
    '',
    '| Work | State |',
    '| --- | --- |',
    '| Release | Waiting |',
    '',
    '- Follow up on release.',
    '- [ ] Run the release check.',
    '',
    '```md',
    '- [ ] An example',
    '```',
  ].join('\n'));
  const { extensions } = await howProject({ root, extensions: [] });
  assert.deepEqual(extensions[0]?.guidance?.limitations, [
    { description: 'prose outside checklist items', locations: [{ file: 'ROADMAP.md', line: 3 }] },
    { description: 'tables', locations: [{ file: 'ROADMAP.md', line: 5 }] },
    { description: 'list items without checkboxes', locations: [{ file: 'ROADMAP.md', line: 9 }] },
    { description: 'code blocks', locations: [{ file: 'ROADMAP.md', line: 12 }] },
  ]);
});

test('how describes configured contributors without running them and allows missing guidance', t => {
  const root = setup(t, '- [ ] A task\n');
  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["liggare","hello-world"]}');
  const options = { encoding: /** @type {const} */ ('utf8'), env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' } };
  const result = spawnSync(process.execPath, [cli, 'how', '--root', root, '--json'], options);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const { extensions } = JSON.parse(result.stdout);
  assert.equal(extensions[0].name, 'roadmap');
  assert.match(extensions[1].guidance.covers[0], /absent\.sqlite/);
  const { description, url, ...hello } = extensions[2];
  assert.deepEqual(hello, { name: 'hello-world', displayName: 'Hello World', provides: ['information'] });
  assert.ok(description);
  assert.match(url, /^https:/);

  const selected = spawnSync(process.execPath, [
    cli, 'how', '--root', root, '--only', 'liggare',
  ], options);
  assert.equal(selected.status, 0, selected.stderr || selected.stdout);
  assert.match(selected.stdout, /^Extension liggare \(Liggare\), for tasks and information\n {2}FIXMEs and due TODOs .*\n {2}https:/m);
  assert.match(selected.stdout, /Other comments are reminders/);
  assert.match(selected.stdout, /even with a future condition/);
  assert.match(selected.stdout, /complete ledger listing can miss a due TODO/);
  assert.match(selected.stdout, /Identical messages in one file/);
});

test('how survives an extension that lists a file which is not there', async t => {
  const root = realpathSync(setup(t, '- [ ] In the root\n'));
  mkdirSync(join(root, TRACKER_DIRS[0]));
  const nested = join(root, 'nested');
  mkdirSync(nested);
  writeFileSync(join(nested, 'ROADMAP.md'), '- [ ] Not linked\n');
  const before = process.cwd();
  t.after(() => process.chdir(before));
  process.chdir(nested);
  const { extensions, notRead } = await howProject({
    extensions: [{ name: 'odd', contribute: async () => ({}), how: () => ({ covers: ['Nothing'], files: ['gone.md'], limitations: [] }) }],
  });
  assert.deepEqual(notRead, [join('nested', 'ROADMAP.md')]);
  assert.deepEqual(extensions.at(-1)?.guidance?.files, ['gone.md']);
});

test('how refuses impossible source references and location counts', async t => {
  const root = setup(t, '- [ ] Check this\n');
  for (const [file, line, additionalLocations] of /** @type {const} */ ([
    ['', 1, 0], ['ROADMAP.md', 0, 0], ['ROADMAP.md', 1.5, 0],
    ['ROADMAP.md', 1, -1], ['ROADMAP.md', 1, 0.1],
  ])) {
    const { extensions } = await howProject({
      root,
      extensions: [{
        name: 'bad',
        contribute: async () => ({}),
        how: () => ({ covers: [], limitations: [{ description: 'plan', locations: [{ file, line }], additionalLocations }] }),
      }],
    });
    const entry = extensions.at(-1);
    assert.equal(entry?.guidance, undefined);
    assert.equal(entry?.code, 'EEXTENSION');
    assert.match(entry?.error ?? '', /invalid answer/);
  }
});

test('how cites an existing roadmap mentioned in code without adding it to the checklist', async t => {
  const root = setup(t, [
    '# Work',
    '- [ ] Check `other/ROADMAP.md` before release.',
    '- [ ] See `missing/ROADMAP.md` and `https://example.com/ROADMAP.md`.',
    '- [ ] See `linked/ROADMAP.md` and [the other plan](linked/ROADMAP.md).',
  ].join('\n'));
  for (const dir of ['other', 'linked', 'ignored']) {
    mkdirSync(join(root, dir));
    writeFileSync(join(root, dir, 'ROADMAP.md'), '# Work\n- [ ] Next\n');
  }
  const other = join('other', 'ROADMAP.md');
  const linked = join('linked', 'ROADMAP.md');
  const { extensions: [entry] } = await howProject({ root });
  assert.deepEqual(entry?.guidance?.files, ['ROADMAP.md', linked]);
  assert.deepEqual(entry?.guidance?.limitations, [{
    description: `roadmap mentioned in code but not linked or selected: ${other}`,
    locations: [{ file: 'ROADMAP.md', line: 2 }],
  }]);
  const { extensions: [selected] } = await howProject({ root, files: ['ROADMAP.md', other] });
  assert.deepEqual(selected?.guidance?.limitations, []);
  const stats = spawnSync(process.execPath, [cli, 'stats', '--root', root, '--json'], { encoding: 'utf8' });
  assert.equal(stats.status, 0, stats.stdout);
  const { checklist, coverage } = JSON.parse(stats.stdout);
  assert.equal(checklist.open, 4);
  assert.equal(coverage[0].state, 'complete', 'the claim is limited to linked roadmaps');
});

test('how recognises another spelling of a linked roadmap and ignores outside mentions', { skip: process.platform === 'win32' }, async t => {
  const parent = setup(t, '# Outside\n- [ ] Do not select this\n');
  const root = join(parent, 'project');
  mkdirSync(join(root, 'nested'), { recursive: true });
  symlinkSync('nested', join(root, 'alias'));
  symlinkSync('..', join(root, 'outside'));
  writeFileSync(join(root, 'ROADMAP.md'), [
    '- [ ] Review `alias/ROADMAP.md`, `outside/ROADMAP.md` and `../ROADMAP.md`.',
    '- [ ] Read [the plan](nested/ROADMAP.md).',
  ].join('\n'));
  writeFileSync(join(root, 'nested', 'ROADMAP.md'), '# Work\n- [ ] Task\n');
  const { extensions: [entry] } = await howProject({ root });
  assert.deepEqual(entry?.guidance?.files, ['ROADMAP.md', join('nested', 'ROADMAP.md')]);
  assert.deepEqual(entry?.guidance?.limitations, []);
});

test('how gives each line once and points to a nested checklist lost inside an HTML block', async t => {
  const root = setup(t, [
    '# Review',
    '',
    '- [ ] Check <kbd>Return</kbd> and <kbd>Space</kbd>',
    '- [ ] Compare `cwv --before <dir> --after',
    '  <dir>` today',
    '  - [ ] Repeat',
  ].join('\n'));
  const { extensions } = await howProject({ root, only: ['roadmap'] });
  assert.deepEqual(extensions[0]?.guidance?.limitations, [
    { description: 'inline HTML', locations: [{ file: 'ROADMAP.md', line: 3 }, { file: 'ROADMAP.md', line: 4 }] },
    { description: 'HTML blocks interrupting checkbox text', locations: [{ file: 'ROADMAP.md', line: 5 }] },
  ]);
});

test('how puts an unread source ahead of files and prose without losing the linking line', async t => {
  const root = setup(t, '# Release\n\nCheck the build number.\n\n[Mac](mac/ROADMAP.md)\n\n- [x] Linux\n');
  const { extensions } = await howProject({ root });
  const guidance = extensions[0]?.guidance;
  assert.deepEqual(guidance?.files, ['ROADMAP.md']);
  assert.deepEqual(guidance?.limitations, [
    {
      description: 'linked roadmap mac/ROADMAP.md, not read because the file does not exist',
      effect: 'omitted',
      locations: [{ file: 'ROADMAP.md', line: 5 }],
    },
    { description: 'prose outside checklist items', locations: [{ file: 'ROADMAP.md', line: 3 }] },
  ]);

  const result = spawnSync(process.execPath, [cli, 'how', '--root', root], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Omitted input .*mac\/ROADMAP\.md.*\n +ROADMAP\.md:5\n +Reads ROADMAP\.md\n +Read the source for prose.*\n +ROADMAP\.md:3/);
});

test('guidance keeps authored order within input problems and within context', async t => {
  const root = setup(t, '- [ ] Check the archive\n');
  /** @type {HowLimitation[]} */
  const limitations = [
    { description: 'Release notes' },
    { description: 'Dates rounded to days', effect: 'changed' },
    { description: 'Tags' },
    { description: 'Archive unavailable', effect: 'omitted' },
  ];
  Object.freeze(limitations);
  const { extensions } = await howProject({
    root,
    extensions: [{
      name: 'review',
      contribute: async () => ({}),
      how: () => ({ covers: ['Release'], limitations }),
    }],
  });
  assert.deepEqual(extensions.at(-1)?.guidance?.limitations, [
    limitations[1], limitations[3], limitations[0], limitations[2],
  ]);
});

test('live coverage reports dropped dependencies even when every row was read', async t => {
  const root = setup(t, '- [ ] Check the archive\n');
  const tasks = join(root, TRACKER_DIRS[0], 'tasks');
  mkdirSync(tasks, { recursive: true });
  const file = join(tasks, 'tasks-app.yml');
  const graph = [
    'tasks:',
    '  - {id: A, type: task, title: Ship, status: pending, deps: [42]}',
    '  - {id: "42", type: task, title: Build, status: pending}',
  ].join('\n');
  writeFileSync(file, graph);
  const options = { root, only: ['diarium'] };
  const project = await loadProject(options);
  const guidance = await howProject(options);
  assert.equal(guidance.warnings, undefined);
  const live = await howProject({ ...options, coverage: true });
  assert.equal(live.extensions[0]?.coverage?.[0]?.state, 'complete');
  assert.match(project.warnings.join(' '), /DROPPED/);
  assert.deepEqual(live.warnings, project.warnings);
  assert.deepEqual(live.errors, project.validation.errors);
  const args = [cli, 'how', '--root', root, '--only', 'diarium', '--coverage'];
  const json = spawnSync(process.execPath, [...args, '--json'], { encoding: 'utf8' });
  assert.equal(json.status, 0, json.stderr);
  const answer = JSON.parse(json.stdout);
  assert.deepEqual(answer.errors, live.errors);
  assert.deepEqual(answer.warnings, live.warnings);
  const text = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(text.status, 0);
  assert.equal(text.stderr, '');
  for (const diagnostic of [...project.warnings, ...project.validation.errors]) {
    assert.equal(json.stderr.split('diarie: ' + diagnostic).length, 2);
    assert.equal(text.stdout.split(diagnostic).length, 2);
  }

  // Repair the edge without changing the coverage claim or the row count.
  assert.ok(computeReady(project).ready.some(task => task.id === 'app/A'));
  writeFileSync(file, graph.replace('[42]', '["42"]'));
  const repaired = await howProject({ ...options, coverage: true });
  assert.deepEqual(repaired.extensions[0]?.coverage, live.extensions[0]?.coverage);
  assert.equal(repaired.warnings, undefined);
  assert.equal(repaired.errors, undefined);
  const { blocked } = computeReady(await loadProject(options));
  assert.deepEqual(blocked[0]?.blockers, ['app/42']);
});

test('coverage composes sources once and keeps only actionable excerpts without invoking other hooks', async t => {
  const root = setup(t, '- [ ] Ship\n');
  const at = { file: 'plan.csv', line: 2, column: 1, text: 'lost' };
  const from = { namespace: 'n', id: 'A' };
  const to = { namespace: 'n', id: 'B' };
  /** @type {string[]} */
  const reads = [];
  const unexpected = t.mock.fn(() => assert.fail('Unexpected hook'));
  const sources = [from, to].map(key => {
    const name = key.id.toLowerCase();
    return {
      name,
      contribute: unexpected,
      lintTasks: unexpected,
      lintSnapshot: unexpected,
      async readSnapshot () {
        reads.push(name);
        return parseSnapshot({
          protocol: 1,
          provider: name,
          scope: name,
          coverage: [{ scope: name, claim: 'all', state: 'complete' }],
          facts: [
            { kind: 'declaration', entity: 'task', key, payload: { type: 'task', status: 'pending' }, at: { file: 'plan.csv' } },
            ...(key === from ? [{ kind: 'relation', relation: 'depends-on', from, to, at: { file: 'plan.csv' } }] : []),
          ],
          diagnostics: key === from
            ? [
                { severity: 'warning', effect: 'omitted', code: 'SKIP', message: 'Skipped input', at },
                { severity: 'warning', code: 'STYLE', message: 'Use a capital', at: { ...at, text: 'private' } },
              ]
            : [],
        });
      },
    };
  });
  await howProject({ root, only: sources });
  assert.deepEqual(reads, []);
  const live = await howProject({ root, only: sources, coverage: true });
  assert.deepEqual(reads, ['a', 'b']);
  assert.deepEqual(live.warnings, ['plan.csv:2:1: Skipped input']);
  assert.deepEqual(live.excerpts, [at]);
  assert.equal(live.errors, undefined);
  const alone = await howProject({ root, only: sources.slice(0, 1), coverage: true });
  assert.match(alone.errors?.join(' ') ?? '', /missing declaration "n\/B"/);
  assert.equal(unexpected.mock.callCount(), 0);
});
