import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { compare } from '../scripts/pr-preview/compare.js';
import { render } from '../scripts/pr-preview/render.js';

/** @import { TestContext } from 'node:test' */

const refs = { repo: 'example/plan', base: 'a'.repeat(40), head: 'b'.repeat(40) };

/**
 * @param {TestContext} t
 * @param {Record<string, string>} files
 * @returns {string}
 */
function plan (t, files) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-plan-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const [file, body] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return root;
}

test('a prerequisite can change readiness without edits to the dependent task', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, deps: [A] }
`;
  const report = await compare(plan(t, { [file]: original }), plan(t, { [file]: original.replace('pending', 'completed') }));
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.tasks.map(({ after, before }) => [before?.context, before?.state, after?.state]), [
    ['demo/A', 'ready', 'completed'],
    ['demo/B', 'blocked', 'ready'],
  ]);
  const html = render(report, refs);
  assert.ok(html.includes('blocked → ready'));
  assert.ok(html.includes(`/blob/${refs.head}/${file}`));
});

test('moving lines and reordering duplicate titles preserve the checked and open counts', async t => {
  const before = plan(t, { 'ROADMAP.md': '# Plan\n- [ ] Same\n- [x] Same\n- [ ] Same\n' });
  const after = plan(t, { 'ROADMAP.md': '# Plan\n\n- [x] Same\n- [ ] Same\n- [ ] Same\n' });
  assert.deepEqual(await compare(before, after), { problems: [], roadmap: [], tasks: [] });
});

test('reports checkbox transitions, link edits, marks and removal from a linked roadmap separately', async t => {
  const root = { 'ROADMAP.md': '[Subproject](./sub/ROADMAP.md)\n\n- [ ] Ship\n' };
  const path = 'sub/ROADMAP.md';
  const before = plan(t, { ...root, [path]: '- [ ] Ship\n- [ ] [Check](one)\n- [ ] Pending\n' });
  const after = plan(t, { ...root, [path]: '- [x] Ship\n- [ ] [Check](two)\n- [~] Active\n' });
  const report = await compare(before, after);
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.roadmap.map(({ after, before }) => [before?.state, after?.state]), [
    ['open', 'checked'], ['open', 'open'], ['open', undefined], [undefined, '[~]'],
  ]);
  const html = render(report, refs);
  assert.ok(html.includes(`/blob/${refs.base}/sub/ROADMAP.md#L3`));
  assert.ok(html.includes('Removed'));
  assert.ok(html.includes('one</li>') && html.includes('two</li>'));
});

test('a broken link or unreadable task store cannot masquerade as removed work', async t => {
  const link = { 'ROADMAP.md': '[Plan](./sub/ROADMAP.md)' };
  const before = plan(t, { ...link, 'sub/ROADMAP.md': '- [ ] Review' });
  for (const after of [plan(t, link), plan(t, { '.diarium/tasks/tasks-demo.yml': 'tasks: [' })]) {
    const report = await compare(before, after);
    assert.ok(report.problems.some(message => message.startsWith('Head')));
    assert.deepEqual(report.roadmap, []);
    assert.match(render(report, refs), /Comparison unavailable/);
  }
});

test('project configuration stays off and a title cannot inject HTML', async t => {
  const before = plan(t, { 'ROADMAP.md': '# Plan' });
  const after = plan(t, { 'ROADMAP.md': '- [ ] `<script>alert(1)</script>`', 'diarie.config.json': 'broken' });
  const report = await compare(before, after);
  assert.deepEqual(report.problems, []);
  const html = render(report, refs);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('adding or removing a task keeps its details and the correct revision link', async t => {
  const file = 'diarium/tasks/tasks-demo.yml';
  const empty = plan(t, { 'ROADMAP.md': '# Plan' });
  const task = plan(t, {
    'ROADMAP.md': '# Plan',
    [file]: 'tasks: [{ id: A, type: task, title: Review, priority: high, status: pending, acceptance_criteria: [Check the result] }]',
  });
  const added = render(await compare(empty, task), refs);
  const removed = render(await compare(task, empty), refs);
  assert.ok(added.includes('Check the result') && added.includes(`/blob/${refs.head}/${file}`));
  assert.ok(removed.includes('Removed') && removed.includes(`/blob/${refs.base}/${file}`));
  assert.ok(!removed.includes(`/blob/${refs.head}/${file}`));
});
