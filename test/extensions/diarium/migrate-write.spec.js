import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runMigration } from '../../../lib/extensions/diarium/migrate/bootstrap.js';
import { writeMigration } from '../../../lib/extensions/diarium/migrate/write.js';
import { INIT_LOCK } from '../../../lib/extensions/diarium/schema.js';
import { InputError } from '../../../lib/utils/errors.js';

for (const failRestore of [false, true]) {
  const outcome = failRestore ? 'keeps the previous files for manual recovery' : 'undoes all earlier replacements';
  test(`a write failure during a redo ${outcome}`, async t => {
    const root = fs.mkdtempSync(join(tmpdir(), 'diarie-restore-'));
    t.after(() => fs.rmSync(root, { force: true, recursive: true }));
    const store = join(root, 'diarium');
    const tasks = join('diarium', 'tasks', 'tasks-main.yml');
    const archive = join('diarium', '_archive', 'bd-final-export.jsonl');
    const record = join('diarium', 'decisions', 'new.md');
    fs.mkdirSync(join(store, 'tasks'), { recursive: true });
    fs.mkdirSync(join(store, '_archive'));
    fs.writeFileSync(join(root, tasks), 'old graph');
    fs.writeFileSync(join(root, archive), 'old archive');

    const rename = fs.renameSync;
    const mock = t.mock.method(fs, 'renameSync', (/** @type {string} */ from, /** @type {string} */ to) => {
      if (to === join(root, archive)) {
        assert.equal(fs.readFileSync(join(root, tasks), 'utf8'), 'new graph');
        assert.equal(fs.readFileSync(join(root, record), 'utf8'), 'new record');
        throw new Error('archive replacement failed');
      }
      if (failRestore && from === join(root, INIT_LOCK, 'previous', tasks)) throw new Error('restore failed');
      rename(from, to);
    });
    syncBuiltinESMExports();
    t.after(() => {
      mock.mock.restore();
      syncBuiltinESMExports();
    });

    await assert.rejects(writeMigration(root, 'diarium', () => {
      assert.ok(fs.existsSync(join(root, INIT_LOCK)));
      return Promise.resolve();
    }, [
      [tasks, 'new graph'], [record, 'new record'], [archive, 'new archive'],
    ], { name: 'migration.json', data: { version: 1 } }), (/** @type {unknown} */ error) => {
      assert.ok(error instanceof InputError);
      assert.equal(error.code, 'EWRITE');
      assert.match(error.message, /archive replacement failed/);
      if (failRestore) assert.ok(error.body?.includes(join(root, INIT_LOCK, 'previous')));
      return true;
    });

    assert.equal(fs.existsSync(join(root, 'migration.json')), false);
    assert.equal(fs.readFileSync(join(root, archive), 'utf8'), 'old archive');
    assert.equal(fs.existsSync(join(store, 'decisions')), false);
    assert.equal(fs.existsSync(join(root, INIT_LOCK)), failRestore);
    const original = failRestore ? join(root, INIT_LOCK, 'previous', tasks) : join(root, tasks);
    assert.equal(fs.readFileSync(original, 'utf8'), 'old graph');
  });
}

test('a redo validates the retained tasks committed just before it acquired the lock', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'diarie-concurrent-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
  const store = join(root, 'diarium');
  const backlog = join(store, 'tasks/tasks-backlog.yml');
  fs.mkdirSync(join(store, 'tasks'), { recursive: true });
  fs.writeFileSync(backlog, 'tasks:\n  - {id: build, title: Build, type: task, status: pending}\n');

  const build = { _type: 'issue', id: 'build', title: 'Build', status: 'open', issue_type: 'task', priority: 2 };
  const ship = { ...build, id: 'ship', title: 'Ship', dependencies: [{ type: 'blocks', depends_on_id: 'build' }] };
  const release = join(root, 'release.jsonl');
  const replacement = join(root, 'replacement.jsonl');
  const snapshot = JSON.stringify(build) + '\n' + JSON.stringify(ship) + '\n';
  fs.writeFileSync(release, snapshot);
  fs.writeFileSync(replacement, JSON.stringify({ ...build, id: 'other', title: 'Other' }) + '\n');

  // Run the competing writer to completion at the lock boundary, without sleeps.
  const mkdir = fs.mkdirSync;
  const mock = t.mock.method(fs, 'mkdirSync', (/** @type {Parameters<typeof mkdir>} */ ...args) => {
    if (args[0] === join(root, INIT_LOCK)) {
      execFileSync(process.execPath, [cli, 'migrate', release, '--root', root, '--force', '--epic', 'ship=release']);
    }
    return mkdir(...args);
  });
  syncBuiltinESMExports();
  t.after(() => {
    mock.mock.restore();
    syncBuiltinESMExports();
  });

  await assert.rejects(runMigration([replacement, '--root', root, '--force']), (/** @type {unknown} */ error) => {
    assert.ok(error instanceof InputError);
    assert.equal(error.code, 'EUSAGE');
    assert.match(error.body ?? '', /release: task ship: dep .*backlog\/build.*does not exist/);
    return true;
  });
  assert.equal(fs.existsSync(join(root, INIT_LOCK)), false);
  assert.equal(fs.readFileSync(join(store, '_archive/bd-final-export.jsonl'), 'utf8'), snapshot);
  assert.ok(fs.existsSync(join(store, 'tasks/tasks-release.yml')));
  execFileSync(process.execPath, [cli, 'validate', '--root', root, '--only', 'diarium']);
});

test('a redo refuses a linked archive directory before committing the graph or report', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'diarie-linked-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const store = join(root, 'diarium');
  const other = join(root, 'other');
  fs.mkdirSync(store);
  fs.mkdirSync(other);
  fs.symlinkSync(other, join(store, '_archive'), 'junction');
  const archive = join('diarium', '_archive', 'bd-final-export.jsonl');
  await assert.rejects(writeMigration(root, 'diarium', async () => {}, [
    [join('diarium', 'tasks', 'tasks-main.yml'), 'new graph'], [archive, 'new archive'],
  ], { name: 'migration.json', data: {} }), { code: 'EWRITE' });
  assert.deepEqual(fs.readdirSync(other), []);
  assert.deepEqual(fs.readdirSync(store), ['_archive']);
  assert.equal(fs.existsSync(join(root, 'migration.json')), false);
});
