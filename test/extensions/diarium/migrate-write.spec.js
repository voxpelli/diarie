import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { writeMigration } from '../../../lib/extensions/diarium/migrate/write.js';
import { INIT_LOCK } from '../../../lib/extensions/diarium/schema.js';
import { InputError } from '../../../lib/utils/errors.js';

for (const failRestore of [false, true]) {
  const outcome = failRestore ? 'keeps the previous files for manual recovery' : 'undoes all earlier replacements';
  test(`a write failure during a redo ${outcome}`, t => {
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

    assert.throws(() => writeMigration(root, 'diarium', true, [
      [tasks, 'new graph'], [record, 'new record'], [archive, 'new archive'],
    ]), (/** @type {unknown} */ error) => {
      assert.ok(error instanceof InputError);
      assert.equal(error.code, 'EWRITE');
      assert.match(error.message, /archive replacement failed/);
      if (failRestore) assert.ok(error.body?.includes(join(root, INIT_LOCK, 'previous')));
      return true;
    });

    assert.equal(fs.readFileSync(join(root, archive), 'utf8'), 'old archive');
    assert.equal(fs.existsSync(join(store, 'decisions')), false);
    assert.equal(fs.existsSync(join(root, INIT_LOCK)), failRestore);
    const original = failRestore ? join(root, INIT_LOCK, 'previous', tasks) : join(root, tasks);
    assert.equal(fs.readFileSync(original, 'utf8'), 'old graph');
  });
}
