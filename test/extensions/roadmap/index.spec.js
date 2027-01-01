import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { computeStats, howProject, loadProject } from 'diarie';
import { parseRoadmap } from '../../../lib/extensions/roadmap/parse.js';

/** @import { ChecklistItem } from '../../../lib/extensions.js' */
/** @import { SpawnSyncReturns } from 'node:child_process' */

const markdown = [
  '---',
  'example: |',
  '  - [ ] Frontmatter example',
  '---',
  '# Current',
  '### Verification',
  '- [ ] **Confirm** #42 in [the issue][issue].',
  '  Follow up with [notes](notes.md).',
  '  - [X] Capture voxpelli/project#17 using `#999`.',
  'Ordinary prose.',
  '',
  '```md',
  '- [ ] A code example',
  '```',
  '',
  '## Later',
  '> - [ ] Deferred consideration.',
  '',
  '[issue]: https://github.com/voxpelli/project/issues/42',
].join('\n');

test('reads actual checkboxes with location, heading context and written references', () => {
  assert.deepEqual(parseRoadmap('ROADMAP.md', markdown).items, [
    {
      title: 'Confirm #42 in the issue. Follow up with notes.',
      checked: false,
      headings: ['Current', 'Verification'],
      at: { file: 'ROADMAP.md', start: 7, end: 8, unit: 'line' },
      issueRefs: ['#42'],
      links: ['https://github.com/voxpelli/project/issues/42', 'notes.md'],
    },
    {
      title: 'Capture voxpelli/project#17 using #999. Ordinary prose.',
      checked: true,
      headings: ['Current', 'Verification'],
      at: { file: 'ROADMAP.md', start: 9, end: 10, unit: 'line' },
      issueRefs: ['voxpelli/project#17'],
      links: [],
    },
    {
      title: 'Deferred consideration.',
      annotation: '[quoted]',
      checked: false,
      headings: ['Current', 'Later'],
      at: { file: 'ROADMAP.md', start: 17, end: 17, unit: 'line' },
      issueRefs: [],
      links: [],
    },
  ]);
});

test('coverage gaps distinguish raw HTML and YAML frontmatter', () => {
  const parsed = parseRoadmap('ROADMAP.md', [
    '---',
    'project: true',
    '---',
    '<aside>Raw</aside>',
    '- [ ]',
  ].join('\n'), true);
  assert.deepEqual(parsed.gaps.map(gap => gap.description), [
    'YAML front matter',
    'raw HTML blocks',
  ]);
  assert.deepEqual(parsed.items, []);
});

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));

test('CLI reports selected checkboxes without writes and distinguishes absent sources from empty ones', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-roadmap-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), markdown);
  writeFileSync(join(root, 'empty.md'), '# Intent only\n');
  /**
   * @param {string[]} args
   * @returns {SpawnSyncReturns<string>}
   */
  const run = (...args) => spawnSync(process.execPath, [cli, 'ready', '--json', '--root', root, ...args], { encoding: 'utf8' });

  const open = run();
  assert.equal(open.status, 0, open.stderr);
  assert.equal(JSON.parse(open.stdout).items.length, 2);
  assert.equal(JSON.parse(open.stdout).items[1].annotation, '[quoted]');
  const pending = run('--filter', 'pending');
  assert.equal(pending.status, 0, pending.stderr);
  assert.deepEqual(JSON.parse(pending.stdout).items, JSON.parse(open.stdout).items);

  assert.equal(JSON.parse(open.stdout).contributions, undefined);
  const unavailable = spawnSync(process.execPath, [cli, 'ready', '--json', '--root', root, '--extension', 'liggare'], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  assert.equal(unavailable.status, 1);
  assert.equal(JSON.parse(unavailable.stdout).code, 'ENOSOURCE');

  const empty = run('empty.md');
  assert.equal(empty.status, 0, empty.stderr);
  assert.deepEqual(JSON.parse(empty.stdout), {
    ready: [],
    blocked: [],
    needsAttention: [],
    items: [],
    coverage: [{
      scope: 'empty.md',
      claim: 'Markdown checkboxes from 1 visited roadmap file(s) and in-project linked roadmaps',
      state: 'complete',
    }],
    hint: 'Nothing to check off was found, done or not. Run `diarie how` to see what was left out.',
  });

  const missing = run('empty.md', 'missing.md');
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).code, 'ENOSOURCE');
  assert.equal(run('--filter', 'ready').status, 1);

  assert.deepEqual(readdirSync(root).toSorted(), ['ROADMAP.md', 'empty.md']);
  assert.equal(readFileSync(join(root, 'ROADMAP.md'), 'utf8'), markdown);
});

test('extension facts cite the paragraphs that supply issue links while items point to the checkbox', async t => {
  const root = mkdtempSync(join(tmpdir(), 'roadmap-citations-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = 'ROADMAP.md';
  writeFileSync(join(root, file), [
    '- [ ] Compare the scanners.',
    '',
    '  Share the [fixtures](https://github.com/voxpelli/liggare-mcp/issues/41).',
    '  - [ ] Check the subset.',
  ].join('\n'));
  const { facts, items } = await loadProject({ root });
  assert.deepEqual(facts.map(fact => fact.at), [
    { file, start: 1, end: 3, unit: 'line' },
    { file, start: 4, end: 4, unit: 'line' },
  ]);
  assert.deepEqual(items.map(item => item.source), [{ file, line: 1 }, { file, line: 4 }]);
  assert.deepEqual(items[0]?.links, ['https://github.com/voxpelli/liggare-mcp/issues/41']);
});

test('library preserves source order and counts every checkbox', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-project-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const files = ['ROADMAP.md', 'PLAN.md'];
  writeFileSync(join(root, 'ROADMAP.md'), '- [x] First\n- [ ] Later\n');
  writeFileSync(join(root, 'PLAN.md'), '- [x] Second\n');
  const result = await loadProject({ root, files });
  assert.equal(computeStats(result).checklist?.total, 3);
  assert.deepEqual(result.items.filter(item => item.checked).map(item => item.source.file), files);
});

test('the repository roadmap discovers Liggare checklist items with their original locations', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const file = join('packages', 'diarie-liggare', 'ROADMAP.md');
  const expected = parseRoadmap(file, readFileSync(join(root, file), 'utf8')).items
    .filter(item => !item.checked)
    .map(({ at, ...item }) => ({ ...item, source: { file, line: at.start } }));
  assert.ok(expected.length > 0);

  const run = spawnSync(process.execPath, [
    cli, 'ready', '--root', root, 'ROADMAP.md', '--json',
  ], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.deepEqual(JSON.parse(run.stdout).items.filter((/** @type {ChecklistItem} */ item) =>
    item.source.file === file), expected);
});

test('linked roadmaps follow document order and skip duplicates, cycles and out-of-root links', async t => {
  const sandbox = mkdtempSync(join(tmpdir(), 'diarie-linked-roadmaps-'));
  t.after(() => rmSync(sandbox, { force: true, recursive: true }));
  const root = join(sandbox, 'project');
  for (const dir of ['First roadmap/deep', 'second', 'unlinked']) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, 'ROADMAP.md'), [
    '- [ ] Root',
    '',
    '[First][first]',
    '[Second](second/ROADMAP.md)',
    '[Duplicate](./First%20roadmap/ROADMAP.md)',
    '[External](https://example.com/REMOTE/ROADMAP.md)',
    '[Outside](../ROADMAP.md)',
    '[Ordinary Markdown](notes.md)',
    '',
    '[Unused]: unlinked/ROADMAP.md',
    '[first]: First%20roadmap/ROADMAP.md#work',
  ].join('\n'));
  writeFileSync(join(root, 'First roadmap/ROADMAP.md'), '- [ ] First\n\n[Deep](deep/ROADMAP.md)\n');
  writeFileSync(join(root, 'First roadmap/deep/ROADMAP.md'), '- [ ] Deep\n\n[Cycle](../../ROADMAP.md)\n');
  writeFileSync(join(root, 'second/ROADMAP.md'), '- [ ] Second\n');
  writeFileSync(join(root, 'unlinked/ROADMAP.md'), '- [ ] Unlinked\n');
  writeFileSync(join(sandbox, 'ROADMAP.md'), '- [ ] Outside\n');
  if (process.platform !== 'win32') {
    symlinkSync(sandbox, join(root, 'alias'), 'dir');
    appendFileSync(join(root, 'ROADMAP.md'), '\n\n[Symlink outside](alias/ROADMAP.md)\n');
  }
  const project = await loadProject({ root, files: ['ROADMAP.md', 'second/ROADMAP.md'] });
  assert.deepEqual(project.items.map(item => item.title), ['Root', 'First', 'Deep', 'Second']);
  assert.equal(project.validation.fileCount, 4);
  assert.equal(computeStats(project).checklist?.total, 4);
});

test('roadmap aliases resolve links and mentions from the same directory in either order', {
  skip: process.platform === 'win32',
}, async t => {
  const sandbox = mkdtempSync(join(tmpdir(), 'diarie-aliases-'));
  t.after(() => rmSync(sandbox, { force: true, recursive: true }));
  const root = join(sandbox, 'project');
  mkdirSync(join(sandbox, 'real'));
  symlinkSync('real', root, 'dir');
  for (const dir of ['shared', 'first', 'second']) {
    mkdirSync(join(root, dir, 'child'), { recursive: true });
    writeFileSync(join(root, dir, 'child/ROADMAP.md'), `- [ ] ${dir} child\n`);
  }
  writeFileSync(join(root, 'shared/ROADMAP.md'), '- [ ] Shared\n\n[Child](child/ROADMAP.md)\n\n`extra/ROADMAP.md`\n');
  mkdirSync(join(root, 'shared/extra'));
  writeFileSync(join(root, 'shared/extra/ROADMAP.md'), '- [ ] Mention only\n');
  for (const alias of ['first', 'second']) symlinkSync('../shared/ROADMAP.md', join(root, alias, 'ROADMAP.md'));

  const child = 'shared/child/ROADMAP.md';
  for (const order of [['first', 'second'], ['second', 'first']]) {
    const source = `${order[0]}/ROADMAP.md`;
    writeFileSync(join(root, 'ROADMAP.md'), order.map(dir => `[${dir}](${dir}/ROADMAP.md)`).join('\n\n'));
    const project = await loadProject({ root });
    assert.deepEqual(project.items.map(item => [item.title, item.source.file]), [['Shared', source], ['shared child', child]]);
    assert.equal(project.coverage[0]?.state, 'complete');
    assert.ok(project.facts.some(fact => fact.kind === 'relation' && fact.relation === 'links-to' &&
      fact.fromScope === source && fact.toScope === child));
    const { extensions: [entry] } = await howProject({ root });
    const mention = entry?.guidance?.limitations.find(gap => gap.description.includes('shared/extra/ROADMAP.md'));
    assert.deepEqual(mention?.locations, [{ file: source, line: 5 }]);
  }

  rmSync(join(root, child));
  const missing = await loadProject({ root });
  assert.equal(missing.coverage[0]?.state, 'partial');
  assert.deepEqual(missing.items.map(item => item.title), ['Shared']);
});

test('an unread linked roadmap is reported and leaves the rest usable', async t => {
  const sandbox = mkdtempSync(join(tmpdir(), 'diarie-missing-roadmap-'));
  t.after(() => rmSync(sandbox, { force: true, recursive: true }));
  const root = join(sandbox, 'project');
  mkdirSync(root);
  writeFileSync(join(sandbox, 'ROADMAP.md'), '- [ ] Never shown\n');
  writeFileSync(join(root, 'ROADMAP.md'), [
    '- [ ] Kept',
    '',
    '[Missing](nested/ROADMAP.md)',
    '[Outside](../ROADMAP.md)',
    '[Malformed](%E0%A4/ROADMAP.md)',
    '[Absolute](/docs/ROADMAP.md)',
    '[Remote](https://example.com/ROADMAP.md) [Other](notes.md)',
  ].join('\n'));

  const project = await loadProject({ root, extensions: [] });
  assert.deepEqual(project.items.map(item => item.title), ['Kept']);
  assert.equal(project.coverage[0]?.state, 'partial');
  const warnings = project.warnings.join('\n');
  assert.equal(project.warnings.length, 4);
  assert.match(warnings, /^ROADMAP\.md:3: .*nested\/ROADMAP\.md was not read because the file does not exist/m);
  assert.match(warnings, /^ROADMAP\.md:4: .*outside the project/m);
  assert.match(warnings, /^ROADMAP\.md:5: .*percent-encoding/m);
  assert.match(warnings, /^ROADMAP\.md:6: .*absolute/m);

  /**
   * @param {string[]} args
   * @returns {SpawnSyncReturns<string>}
   */
  const run = (...args) => spawnSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' });
  for (const args of [['ready'], ['ready', '--filter', 'pending'], ['stats'], ['stats', '--stale']]) {
    const result = run(...args);
    assert.equal(result.status, 0, args.join(' '));
    assert.match(result.stdout, /^Incomplete \(partial\) — ROADMAP\.md: .*nested\/ROADMAP\.md \(ROADMAP\.md:3\)/m, args.join(' '));
  }
  assert.equal(JSON.parse(run('stats', '--stale', '--json').stdout).coverage[0].state, 'partial');
  assert.equal(run('ready', '--strict').status, 2);
  assert.equal(run('validate').status, 2);
  assert.match(run('how').stdout, /nested\/ROADMAP\.md, not read because the file does not exist/);
});

test('a repeated link is one relation, at the line that wrote it', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-repeated-link-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, 'nested'));
  writeFileSync(join(root, 'ROADMAP.md'), '# Plan\n\n[One](nested/ROADMAP.md)\n[Two](nested/ROADMAP.md)\n');
  writeFileSync(join(root, 'nested', 'ROADMAP.md'), '- [ ] Item\n');
  const { facts } = await loadProject({ root, extensions: [] });
  const links = facts.filter(fact => fact.kind === 'relation');
  assert.deepEqual(links.map(link => 'start' in link.at && link.at.start), [3]);
});

test('ready groups items by roadmap and heading path in both text views', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-roadmap-headings-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, 'nested'));
  writeFileSync(join(root, 'ROADMAP.md'), [
    '# Roadmap',
    '',
    '## Next',
    '',
    '- [ ] First',
    '- [ ] Second',
    '- [x] Finished',
    '',
    '### Verification',
    '',
    '- [ ] Child',
    '',
    '[Nested roadmap](nested/ROADMAP.md)',
  ].join('\n'));
  writeFileSync(join(root, 'nested', 'ROADMAP.md'), '# Roadmap\n\n## Next\n\n- [ ] Nested\n');
  const ready = spawnSync(process.execPath, [cli, 'ready', '--root', root], { encoding: 'utf8' });
  assert.equal(ready.status, 0, ready.stderr);
  assert.deepEqual(ready.stdout.trimEnd().split('\n'), [
    'Open candidates (4)',
    '',
    'ROADMAP.md — Roadmap / Next',
    '  [ ] First — ROADMAP.md:5',
    '  [ ] Second — ROADMAP.md:6',
    '',
    'ROADMAP.md — Roadmap / Next / Verification',
    '  [ ] Child — ROADMAP.md:11',
    '',
    `${join('nested', 'ROADMAP.md')} — Roadmap / Next`,
    `  [ ] Nested — ${join('nested', 'ROADMAP.md')}:5`,
  ]);

  const filtered = spawnSync(process.execPath, [
    cli, 'ready', '--root', root, '--filter', 'completed',
  ], { encoding: 'utf8' });
  assert.equal(filtered.status, 0, filtered.stderr);
  assert.deepEqual(filtered.stdout.trimEnd().split('\n'), [
    'ROADMAP.md — Roadmap / Next',
    '  [x] Finished — ROADMAP.md:7',
  ]);
});

test('a native ID says where an item was in one read, and is no lasting identity', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-native-id-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const idsOf = async (/** @type {string} */ markdown) => {
    writeFileSync(join(root, 'ROADMAP.md'), markdown);
    const { facts } = await loadProject({ root, extensions: [] });
    return facts.flatMap(fact => fact.kind === 'observation' ? [fact.nativeId] : []);
  };
  assert.deepEqual(await idsOf('- [ ] Item\n'), ['ROADMAP.md:1']);
  assert.deepEqual(await idsOf('# Plan\n\n- [ ] Item\n'), ['ROADMAP.md:3']);
});

test('checkbox text matches visible words across breaks and hidden comments', () => {
  const { items } = parseRoadmap('ROADMAP.md', [
    '# Release <!-- pilot -->',
    '',
    '- [ ] Check  ',
    '  the **archive <!-- mac -->**',
    '- [x] Sign\\',
    '  here',
    '## <!-- hidden section -->',
    '- [ ] Show `<!-- literal -->` and <kbd>Return</kbd>',
    '- [ ] <!-- no visible words -->',
  ].join('\n'));
  assert.deepEqual(items.map(item => item.title), ['Check the archive', 'Sign here', 'Show <!-- literal --> and <kbd>Return</kbd>', '']);
  assert.deepEqual(items[0]?.headings, ['Release']);
  assert.deepEqual(items[2]?.headings, ['Release']);
});

test('how distinguishes a literal placeholder from a block interrupting a checkbox', () => {
  const { gaps, items } = parseRoadmap('ROADMAP.md', [
    '- [ ] Compare `cwv --before <dir> --after',
    '  <dir>` today',
    '  - [ ] Repeat',
  ].join('\n'), true);
  assert.deepEqual(items.map(item => item.title), ['Compare `cwv --before <dir> --after']);
  assert.deepEqual(gaps, [
    { line: 1, description: 'inline HTML' },
    { line: 2, description: 'HTML blocks interrupting checkbox text' },
  ]);

  const wrapped = parseRoadmap('ROADMAP.md', [
    '- [ ] Compare `cwv --before <dir>',
    '  --after <dir>` today',
    '  - [ ] Repeat',
  ].join('\n'), true);
  assert.deepEqual(wrapped.items.map(item => item.title), ['Compare cwv --before <dir> --after <dir> today', 'Repeat']);
  assert.deepEqual(wrapped.gaps, []);
});

test('strikethrough belongs to the checkbox’s own paragraphs and leaves its state intact', () => {
  const { items } = parseRoadmap('ROADMAP.md', [
    '- [ ] Parent with `~~code~~`',
    '  - [x] ~~**Child**~~',
    '- [ ] \\~\\~escaped\\~\\~',
    '',
    '> - [x] A ~~removed~~ word',
  ].join('\n'));
  assert.deepEqual(items.map(item => [item.checked, item.hasStrikethrough, item.annotation]), [
    [false, undefined, undefined],
    [true, true, undefined],
    [false, undefined, undefined],
    [true, true, '[quoted]'],
  ]);
});
