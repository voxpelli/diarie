import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProject } from 'diarie';

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));

test('hello-world contributes a message through the library and CLI', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-hello-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  const expected = { name: 'hello-world', messages: ['Hello from Diarie!'] };
  const project = await loadProject({ root, extensions: ['hello-world'] });
  assert.deepEqual(project.contributions, [expected]);

  const dependent = {
    name: 'dependent',
    dependencies: ['hello-world'],
    async contribute () { return { messages: ['Loaded after Hello World.'] }; },
  };
  const withDependency = await loadProject({ root, extensions: [dependent] });
  assert.deepEqual(withDependency.contributions.map(entry => entry.name), ['hello-world', 'dependent']);

  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["hello-world"]}');
  const configured = await loadProject({ root });
  assert.deepEqual(configured.contributions, [expected]);

  const result = spawnSync(process.execPath, [cli, 'ready', '--root', root, '--extension', 'hello-world'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Hello from Diarie!/);
});
