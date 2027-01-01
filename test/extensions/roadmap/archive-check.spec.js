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
  computeReady, computeStats, howProject, lintProject, loadProject,
} from 'diarie';

import { readExample } from '../../../brand/roadmap-reading.js';
import { releaseCases } from '../../../examples/archive-check/cases.js';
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
  assert.deepEqual(computeReady(project).items, []);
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

  for (const struck of [
    a.replace('archive', '~~archive~~'),
    '- [x] Check the archive\n\n  ~~[result](https://builds.example.org/a31e42f)~~',
  ]) {
    writeFileSync(mac, macPlan + struck + '\n');
    const invalid = await lintProject(opts);
    assert.match(invalid.errors.join(' '), /ROADMAP\.md:5: Mac check contains strikethrough/);
    writeFileSync(mac, macPlan + struck + '\n\n' + a + '\n');
    const current = await lintProject(opts);
    assert.deepEqual(current.errors, []);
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

test('two checked boxes can have different evidence in the CLI, library and browser', async t => {
  const root = mkdtempSync(join(tmpdir(), 'diarie-cases-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(rule, join(root, 'node_modules', 'diarie-archive-check'), { recursive: true });
  const expected = [/ROADMAP\.md:7: link the Mac result/, /ROADMAP\.md:7: Mac check contains strikethrough/, undefined, undefined];
  assert.equal(releaseCases.length, expected.length);
  for (const [i, source] of releaseCases.entries()) {
    writeFileSync(join(root, 'ROADMAP.md'), source);
    const project = await loadProject({ root });
    assert.deepEqual(computeStats(project).checklist, { total: 2, checked: 2, open: 0 });
    assert.deepEqual(computeReady(project).items, []);
    assert.deepEqual(project.items.map(item => item.source.line), [4, 7]);
    const report = await lintProject({ root, extensions: [archiveCheck] });
    const error = expected[i];
    if (error) assert.match(report.errors.join(' '), error);
    else assert.deepEqual(report.errors, []);
    const run = spawnSync(process.execPath, [cli, 'validate', '--root', root, '--extension', 'archive-check', '--json'], { encoding: 'utf8' });
    assert.equal(run.status, error ? 2 : 0, run.stdout);
    assert.deepEqual(JSON.parse(run.stdout).errors, report.errors);

    const example = readExample(source, true);
    assert.equal(example.counts, '0 open · 2 checked');
    assert.deepEqual(example.errors, report.errors);
    // A withdrawal stated only in prose passes the link rule. Keep the decisive line visible.
    assert.deepEqual(example.outside.map(row => [row.line, row.title]), [[9, source.split('\n')[8]]]);
    const how = await howProject({ root });
    const { covers, limitations } = how.extensions[0]?.guidance ?? {};
    assert.deepEqual(limitations?.flatMap(gap => gap.locations), [{ file: 'ROADMAP.md', line: 9 }]);
    assert.equal(covers?.some(line => line.includes('strikethrough')), i === 1);
    if (i === 1) {
      const completed = spawnSync(process.execPath, [cli, 'ready', '--root', root, '--filter', 'completed'], { encoding: 'utf8' });
      assert.match(completed.stdout, /\[x\] \[strikethrough\] Check the archive/);
      assert.equal(example.tasks[1]?.title, '[strikethrough] Check the archive');
    }
  }
});
