import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { howProject } from 'diarie';

import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';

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
