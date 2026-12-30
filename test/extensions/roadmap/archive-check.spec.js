import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cpSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { checkExtension } from 'diarie/extensions/testing';
import {
  computeReady, howProject, lintProject, loadProject,
} from 'diarie';

import archiveCheck from '../../../examples/archive-check/index.js';

const cli = fileURLToPath(new URL('../../../cli.js', import.meta.url));
const release = new URL('../../../examples/release/', import.meta.url);
const rule = new URL('../../../examples/archive-check/', import.meta.url);

test('a project can check agreement without reading the wrong roadmap or changing readiness', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-builds-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = join('checks', 'ROADMAP.md');
  const mac = join(root, 'checks', 'package', 'ROADMAP.md');
  const linux = join(root, file);
  cpSync(release, join(root, 'checks'), { recursive: true });
  cpSync(rule, join(root, 'node_modules', 'diarie-archive-check'), { recursive: true });
  const a = '- [x] Check the [archive](https://builds.example.org/a31e42f)';
  const b = a.replace('a31e42f', 'b52ad18');
  const macPlan = '# Release\n\n## Mac\n\n';
  const linuxPlan = '# Release\n\n## Linux\n\n' + a;
  // A second read from the root would find a matching pair in another plan.
  writeFileSync(join(root, 'ROADMAP.md'), linuxPlan + '\n\n' + macPlan + a + '\n');
  writeFileSync(linux, linuxPlan + '\n\n[Mac](package/ROADMAP.md)\n');
  const opts = { root, files: [file], extensions: [archiveCheck] };
  const args = [cli, 'validate', '--root', root, file, '--extension', 'archive-check', '--json'];
  const open = await lintProject(opts);
  assert.match(open.errors.join(' '), /Mac check is open/);
  writeFileSync(mac, macPlan + b + '\n');
  const project = await loadProject(opts);
  assert.deepEqual(computeReady(project).candidates, []);
  assert.deepEqual(project.contributions, []);
  assert.deepEqual(await checkExtension(archiveCheck, project), []);
  const how = await howProject(opts);
  assert.deepEqual(how.extensions.at(-1)?.provides, ['validation']);
  const report = await lintProject(opts);
  assert.equal(report.fileCount, 2);
  assert.match(report.errors.join(' '), /Different archives: Linux .*a31e42f .*ROADMAP\.md:5, Mac .*b52ad18 .*ROADMAP\.md:5/);
  const mismatch = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(mismatch.status, 2, mismatch.stdout);
  assert.deepEqual(JSON.parse(mismatch.stdout).errors, report.errors);

  // The old record has the right link, but it is someone else's report.
  for (const record of ['> ' + a, 'Earlier result[^log]\n\n[^log]:\n    ' + a]) {
    writeFileSync(mac, macPlan + record + '\n');
    const invalid = await lintProject(opts);
    assert.match(invalid.errors.join(' '), /ROADMAP\.md:\d+: .*Mac.*direct/);
  }

  // The reviewer can keep the earlier evidence alongside the retest.
  for (const history of ['> ' + b, '> ### Previous release\n>\n> ' + b]) {
    writeFileSync(mac, macPlan + history + '\n\n' + a + '\n');
    const retest = await lintProject(opts);
    assert.deepEqual(retest.errors, []);
  }
  writeFileSync(mac, macPlan + a + '\n' + a + '\n');
  const duplicate = await lintProject(opts);
  assert.match(duplicate.errors.join(' '), /ROADMAP\.md:5.*ROADMAP\.md:6/);

  for (const bad of ['', a.replace('https://builds.example.org/', './'), a + ' [other](elsewhere)']) {
    writeFileSync(mac, macPlan + bad + '\n');
    const invalid = await lintProject(opts);
    assert.ok(invalid.errors.length, bad);
  }
  writeFileSync(mac, macPlan + a + '\n');
  const complete = await lintProject(opts);
  assert.deepEqual(complete.errors, []);
  const match = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(match.status, 0, match.stdout);
  assert.equal(JSON.parse(match.stdout).clean, true);
});
