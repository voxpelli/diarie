import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';

import { filterProject, howProject, loadProject } from 'diarie';

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
const release = new URL('../../../examples/release/', import.meta.url);

test('a finished check and a missing checklist have different answers, even with no matches', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-release-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(release, root, { recursive: true });
  const file = join('package', 'ROADMAP.md');
  const mac = join(root, file);
  const linux = join(root, 'ROADMAP.md');
  const checked = readFileSync(linux, 'utf8');
  const open = readFileSync(mac, 'utf8');

  /**
   * @param {0|2} expected
   * @returns {Promise<ReturnType<typeof filterProject>>}
   */
  async function pending (expected) {
    const selection = filterProject(await loadProject({ root }), 'pending');
    const result = spawnSync(process.execPath, [
      cli, 'ready', '--root', root, '--filter', 'pending', '--strict', '--json',
    ], { encoding: 'utf8' });
    assert.equal(result.status, expected, result.stdout);
    assert.deepEqual(JSON.parse(result.stdout), selection);
    assert.equal(readFileSync(linux, 'utf8'), checked);
    return selection;
  }

  const { extensions } = await howProject({ root });
  const gaps = extensions[0]?.guidance?.limitations ?? [];
  assert.deepEqual(gaps.flatMap(gap => gap.locations), [
    { file: 'ROADMAP.md', line: 9 }, { file, line: 7 },
  ]);
  const first = await pending(0);
  assert.deepEqual(first.items.map(item => item.source), [{ file, line: 5 }]);
  const done = filterProject(await loadProject({ root }), 'completed');
  assert.equal(first.items[0]?.title, done.items[0]?.title);
  assert.deepEqual(done.items.map(item => item.source), [{ file: 'ROADMAP.md', line: 5 }]);

  renameSync(mac, mac + '.away');
  const missing = await pending(2);
  assert.deepEqual(missing.items, []);
  assert.deepEqual(missing.searched, { tasks: 0, items: 1 });
  assert.equal(missing.coverage[0]?.state, 'partial');
  assert.match(missing.warnings.join('\n'), /ROADMAP\.md:7: .*package\/ROADMAP\.md/);

  renameSync(mac + '.away', mac);
  writeFileSync(mac, 'Package checks\n\n' + open);
  const restored = await pending(0);
  assert.deepEqual(restored.items.map(item => item.source), [{ file, line: 7 }]);

  // Narrow selection is a successful read, even with an unchecked box just one link away.
  const config = join(root, 'diarie.config.json');
  writeFileSync(config, JSON.stringify({ extensions: [['roadmap', { files: ['ROADMAP.md'], followLinks: false }]] }));
  const narrow = await pending(0);
  assert.deepEqual(narrow.items, []);
  assert.deepEqual(narrow.searched, missing.searched);
  assert.equal(narrow.coverage[0]?.state, 'complete');
  for (const flags of [[], ['--filter', 'pending']]) {
    const text = spawnSync(process.execPath, [cli, 'ready', '--root', root, ...flags], { encoding: 'utf8' });
    assert.equal(text.status, 0);
    assert.match(text.stdout, /Searched ROADMAP\.md .*selected files only/);
  }
  rmSync(config);

  const different = readFileSync(mac, 'utf8') + '\nMac passed on b52ad18.\n';
  writeFileSync(mac, different);
  const review = filterProject(await loadProject({ root }), 'pending');
  assert.deepEqual(review.items, restored.items);

  writeFileSync(mac, different.replace('[ ]', '[x]') + '\nRetested a31e42f on Mac. Passed.\n');
  const complete = await pending(0);
  assert.deepEqual(complete.items, []);
  assert.deepEqual(complete.searched, { tasks: 0, items: 2 });
  assert.equal(complete.coverage[0]?.state, 'complete');
  assert.deepEqual(complete.warnings, []);
});
