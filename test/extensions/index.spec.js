import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintProject, loadProject } from 'diarie';

/** @import { SpawnSyncReturns } from 'node:child_process' */

const cli = fileURLToPath(new URL('../../cli.js', import.meta.url));

test('extension selection is rooted, explicit and limited to installed packages', t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-config-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const config = join(root, 'diarie.config.json');
  /**
   * @param {string[]} args
   * @returns {SpawnSyncReturns<string>}
   */
  const run = (...args) => spawnSync(process.execPath, [cli, 'ready', '-j', '--root', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' },
  });
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  writeFileSync(config, '{"extensions":["liggare"]}');
  assert.equal(JSON.parse(run().stdout).contributions[0].code, 'ELIGGARE');
  const noExtensions = run('--no-extensions');
  assert.equal(noExtensions.status, 0);
  assert.equal(JSON.parse(noExtensions.stdout).candidates.length, 1);
  // A selected source is required even if contributions are disabled.
  const sourceFailure = run('--source', 'ROADMAP.md', '--source', 'liggare', '--no-extensions');
  assert.equal(sourceFailure.status, 1);
  assert.equal(JSON.parse(sourceFailure.stdout).code, 'ENOSOURCE');
  assert.equal(JSON.parse(run('--extension', 'unknown').stdout).code, 'ECONFIG');
  assert.equal(JSON.parse(run('--extension', './unknown.js').stdout).code, 'EUSAGE');
  assert.equal(run('--extension', 'liggare', '--no-extensions').status, 1);
  writeFileSync(config, '{"extensions":["./anything.js"]}');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
  assert.equal(JSON.parse(run('--extension', 'liggare').stdout).contributions[0].code, 'ELIGGARE');
  writeFileSync(config, '{');
  assert.equal(JSON.parse(run().stdout).code, 'ECONFIG');
});

test('library orders registered extension dependencies and preserves core data on failure', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-ext-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  const first = { name: 'first', async contribute () { return { due: [] }; } };
  const second = { name: 'second', dependencies: ['first'], async contribute () { throw new Error('offline'); } };
  const project = await loadProject({ root, extensions: [second, first] });
  assert.deepEqual(project.contributions.map(entry => entry.name), ['first', 'second']);
  assert.equal(project.contributions[1]?.error, 'Error: offline');
  assert.equal(project.items.length, 1);
  await assert.rejects(loadProject({ root, extensions: [second] }), { code: 'ECONFIG' });
});

test('extension lint hooks can report diagnostics without running contributions', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-ext-lint-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  let linted = false;
  let contributed = false;
  const extension = {
    name: 'lint-demo',
    async contribute () {
      contributed = true;
      throw new Error('must not fetch contribution data');
    },
    lintTasks () {
      linted = true;
      return {
        errors: ['authored item has a bad reference'],
        warnings: [],
        notices: [],
        fileCount: 0,
        incomplete: ['optional evidence was missing'],
      };
    },
  };
  const report = await lintProject({ root, extensions: [extension, 'hello-world'] });
  assert.equal(linted, true);
  assert.equal(contributed, false);
  assert.deepEqual(report, {
    errors: ['authored item has a bad reference'],
    warnings: [],
    notices: [],
    fileCount: 1,
    incomplete: ['optional evidence was missing'],
  });

  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["liggare"]}');
  const options = { encoding: /** @type {const} */ ('utf8'), env: { ...process.env, LIGGARE_LEDGER: 'absent.sqlite' } };
  const reminders = spawnSync(process.execPath, [cli, 'validate', '--root', root, '--json'], options);
  assert.equal(reminders.status, 0, reminders.stderr || reminders.stdout);
  assert.equal(JSON.parse(reminders.stdout).clean, true);
  const primary = spawnSync(process.execPath, [cli, 'validate', '--root', root, '--source', 'liggare', '--json'], options);
  assert.equal(primary.status, 1, primary.stderr || primary.stdout);
  assert.equal(JSON.parse(primary.stdout).code, 'ENOSOURCE');
});
