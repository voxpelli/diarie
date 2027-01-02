import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';
import { fromHtml } from 'hast-util-from-html';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

import { compare } from '../lib/diff/compare.js';
import { render } from '../lib/diff/html.js';
import { comparisonData } from '../lib/diff/report.js';
import { renderText } from '../lib/diff/text.js';
import { parseMarkdown } from '../lib/utils/markdown.js';

/** @import { TestContext } from 'node:test' */

const refs = { repo: 'example/plan', base: 'a'.repeat(40), head: 'b'.repeat(40) };

test('the offline preview defaults to the system theme with no layout or script controls', () => {
  const html = render({ problems: [], roadmap: [], tasks: [] }, refs);
  assert.match(html, /font-src data:/);
  assert.equal(html.match(/data:font\/woff2;base64,/g)?.length, 2);
  assert.doesNotMatch(html, /@import|url\(["']?https?:/);
  /** @type {[string, string, boolean][]} */
  const choices = [];
  visit(fromHtml(html), 'element', ({ properties, tagName }) => {
    assert.notEqual(tagName, 'script');
    if (tagName === 'input') {
      assert.equal(properties['type'], 'radio');
      if (properties['name'] === 'theme') assert.ok(properties['ariaLabel']);
      choices.push([String(properties['name']), String(properties['value']), Boolean(properties['checked'])]);
    }
  });
  assert.deepEqual(choices, [
    ['theme', 'system', true], ['theme', 'light', false], ['theme', 'dark', false],
  ]);
});

test('a large comparison starts at the outcome level and has a separate title index', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const base = plan(t, { 'ROADMAP.md': '# Plan' });
  const head = plan(t, {
    'ROADMAP.md': '# Plan\n' + '- [ ] Repeat\n'.repeat(9),
    [file]: 'tasks: [{ id: A, type: task, title: Review, status: pending }]',
  });
  const report = await compare(base, head);
  const html = render(report, refs);
  assert.match(html, /<h1>1 task · 9 roadmap items<\/h1>/);
  const tree = parseMarkdown(renderText(report, { markdown: true, refs }));
  visit(tree, 'html', node => assert.fail(`Unexpected raw HTML: ${node.value}`));
  const headings = tree.children.filter(node => node.type === 'heading');
  assert.deepEqual(headings.map(node => node.depth), [1, 2, 3, 2, ...Array.from({ length: 9 }, () => 3)]);
  assert.equal(headings.filter(node => toString(node) === 'Repeat').length, 9);
  const nav = html.slice(html.indexOf('<nav '), html.indexOf('</nav>'));
  assert.match(nav, /<details><summary>Jump to a change<\/summary>/);
  assert.equal(nav.match(/Repeat/g)?.length, 9);
  assert.match(nav, /href="#item-9"/);
  const [, first, second] = html.split('<details class="chapter"');
  assert.match(first ?? '', /^>\s*<summary><h2>.*1 task added/);
  assert.match(second ?? '', /^>\s*<summary><h2>.*9 roadmap items changed.*9 added/);
  assert.match(second ?? '', /<details class="change">\s*<summary><h3>.*Repeat.*<\/h3><\/summary>\s*<div class="evidence" id="item-9" role="group" aria-labelledby="item-9-title" tabindex="-1">/);
  assert.equal(html.match(/<article /g)?.length, 10);
});

test('large roadmap comparisons group by escaped file path and keep targets unique across files', () => {
  const roadmap = Array.from({ length: 10 }, (_, i) => ({
    after: {
      state: 'open',
      title: 'Review',
      context: '',
      fields: {},
      at: { file: i % 2 ? 'ROADMAP.md' : '<script>/plan.md', line: i + 1 },
    },
  }));
  const html = render({ tasks: [], problems: [], roadmap }, refs);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<code>&lt;script&gt;\/plan.md<\/code>/);
  assert.equal(html.match(/<details class="chapter">/g)?.length, 2);
  assert.equal(html.match(/<small>5 added<\/small>/g)?.length, 2);
  for (let i = 1; i <= 10; i++) {
    assert.ok(html.includes(`href="#item-${i}"`));
    assert.ok(html.includes(`id="item-${i}" role="group" aria-labelledby="item-${i}-title" tabindex="-1"`));
  }
});

test('the index links each change to its own evidence even when titles repeat', async t => {
  const base = plan(t, { 'ROADMAP.md': '# Plan' });
  const head = plan(t, { 'ROADMAP.md': '# Plan / Tools\n- [ ] Same\n- [ ] Same' });
  const html = render(await compare(base, head), refs);
  assert.match(html, /<li>Plan \/ Tools<\/li>/);
  assert.match(html, /ROADMAP\.md#L2/);
  assert.match(html, /ROADMAP\.md#L3/);
  assert.match(html, /ROADMAP\.md:2<\/code> <bdi>Same/);
  assert.match(html, /ROADMAP\.md:3<\/code> <bdi>Same/);
  const ids = new Set();
  /** @type {string[]} */
  const links = [];
  visit(fromHtml(html), 'element', ({ properties }) => {
    const { href, id } = properties;
    if (typeof href === 'string' && href.startsWith('#')) links.push(href.slice(1));
    if (id) {
      assert.ok(!ids.has(id));
      ids.add(id);
    }
  });
  assert.equal(links.length, 2);
  assert.match(html, /<details class="change">\s*<summary><h2>/);
  assert.deepEqual(new Set(links.flatMap(link => [link, `${link}-title`])), ids);
});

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
  assert.ok(html.includes('Recorded status · pending'));
  assert.match(html, /<h1>2 tasks changed<\/h1>/);
  assert.match(html, /<summary><h2>.*1 task became ready/);
  assert.equal(html.match(/<details class="chapter" open>/g)?.length, 2);
  assert.match(html, /<summary><h3>.*Review.*Helped unblock 1 task.*<\/summary>/);
  assert.match(html, /Why it’s ready/);
  assert.match(html, /Dependency <a href="#task-1">demo\/A<\/a> was completed\./);
  assert.match(html, /Helped unblock 1 task<\/dt>\s*<dd><ul><li><a href="#task-2">demo\/B<\/a>/);
  assert.doesNotMatch(html, /Dependencies blocking this task/);
  assert.match(html, /id="task-1"/);
  assert.match(html, /1 task marked completed/);
  assert.match(html, /blocked → ready.*dir="auto">Review<\/span>/s);
  assert.ok(html.includes(`/blob/${refs.head}/${file}`));
  const markdown = renderText(report, { markdown: true, refs });
  assert.match(markdown, /## 1 task became ready\n\n### Ship\n\n`demo\/B` · blocked → ready/);
  assert.match(markdown, /Dependency `demo\/A` was completed/);
  assert.ok(markdown.includes(`/blob/${refs.base}/${file}`));
  assert.ok(markdown.includes(`/blob/${refs.head}/${file}`));
  assert.match(renderText(report, {}), /Helped unblock demo\/B/);
  const data = comparisonData(report, refs);
  assert.ok('summary' in data);
  assert.deepEqual(data.summary.taskOutcomes, { completed: 1, becameReady: 1 });
  assert.deepEqual(data.tasks.find(task => task.id === 'demo/B')?.causes, [{ kind: 'dependency', id: 'demo/A' }]);
  assert.deepEqual(data.tasks.find(task => task.id === 'demo/A')?.helpedUnblock, ['demo/B']);
});

test('a child completing does not invent a change to an empty prerequisite list', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, parent: A }
`;
  const report = await compare(plan(t, { [file]: original }), plan(t, { [file]: original.replace('pending, parent', 'completed, parent') }));
  const html = render(report, refs);
  assert.match(html, /Child task <a href="#task-2">demo\/B<\/a> was completed\./);
  assert.match(html, /Helped unblock 1 task/);
  assert.doesNotMatch(html, /Dependencies blocking this task/);
});

test('a removed dependency is never given credit for making the task ready', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, deps: [A] }
`;
  const base = plan(t, { [file]: original });
  const detached = original.replace(', deps: [A]', '');
  for (const updated of [detached, detached.replace('pending', 'completed')]) {
    const report = await compare(base, plan(t, { [file]: updated }));
    const html = render(report, refs);
    assert.match(html, /blocked → ready/);
    assert.match(html, /Dependencies blocking this task/);
    assert.doesNotMatch(html, /Why it’s ready|Helped unblock/);
    assert.doesNotMatch(renderText(report, { markdown: true }), /Why it’s ready|Helped unblock/);
    const data = comparisonData(report, refs);
    assert.ok('tasks' in data);
    assert.deepEqual(data.tasks.find(task => task.id === 'demo/B')?.causes, []);
  }
});

test('credit only goes to fully explained transitions, even with one shared completion', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, deps: [A] }
  - { id: C, type: task, title: Publish, status: pending, deps: [A, D] }
  - { id: D, type: task, title: Verify, status: pending }
  - { id: E, type: task, title: Announce, status: pending, deps: [A] }
`;
  const updated = original.replace('pending', 'completed').replace('[A, D]', '[A]');
  const html = render(await compare(plan(t, { [file]: original }), plan(t, { [file]: updated })), refs);
  assert.match(html, /3 tasks became ready/);
  const impact = html.split('Helped unblock 2 tasks</dt>')[1]?.split('</dd>')[0] ?? '';
  assert.match(impact, /demo\/B/);
  assert.match(impact, /demo\/E/);
  assert.doesNotMatch(impact, /demo\/C/);
});

test('a regression leads the report even when another task becomes ready', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, deps: [A] }
`;
  const updated = original.replace('pending, deps: [A]', 'pending').replace('pending', 'pending, deps: [B]');
  const html = render(await compare(plan(t, { [file]: original }), plan(t, { [file]: updated })), refs);
  assert.match(html, /<details class="chapter" open>\s*<summary><h2>.*1 task became blocked/);
  assert.match(html, /Why it’s blocked/);
  assert.match(html, /Waiting on dependency <a href="#task-2">demo\/B<\/a>\./);
  assert.match(html, /href="#group-2">1 task became ready/);
});

test('shared evidence is recoverable once, preserving order, edits and duplicates', async t => {
  const file = '.diarium/tasks/tasks-demo.yml';
  const base = 'tasks: [{ id: A, type: task, title: Review, status: pending, description: Earlier, acceptance_criteria: [First, Repeat, Repeat, Last] }]';
  const head = base.replace('Earlier', 'Earlier finished').replace('Repeat, Repeat', 'Repeat, Middle, Repeat');
  const html = render(await compare(plan(t, { [file]: base }), plan(t, { [file]: head })), refs);
  assert.match(html, /Still ready/);
  assert.match(html, /Acceptance criteria <small>4 → 5/);
  assert.match(html, /First.*Repeat.*Middle.*Repeat.*Last/s);
  assert.equal(html.match(/Repeat/g)?.length, 2);
  assert.equal(html.match(/Earlier/g)?.length, 1);
  assert.match(html, /<b>Appended<\/b> finished/);
});

test('roadmap coverage changes cite the link and preserve the original item and destination', async t => {
  const child = { 'sub/ROADMAP.md': '- [ ] [See this](./item.md)' };
  const base = plan(t, { ...child, 'ROADMAP.md': '# Plan\n\n[Sub](./sub/ROADMAP.md)' });
  const head = plan(t, { ...child, 'ROADMAP.md': '# Plan' });
  const lost = render(await compare(base, head), refs);
  const gained = render(await compare(head, base), refs);
  assert.match(lost, /No longer linked/);
  assert.ok(lost.includes(`/blob/${refs.base}/ROADMAP.md#L3`));
  assert.doesNotMatch(lost, /Removed from plan/);
  assert.match(gained, /Newly linked/);
  assert.ok(gained.includes(`/blob/${refs.head}/ROADMAP.md#L3`));
  assert.ok(gained.includes('./item.md'));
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
    assert.match(renderText(report, { markdown: true }), /^# Comparison unavailable/);
    assert.ok(!('summary' in comparisonData(report, refs)));
  }
});

test('Markdown headings and terminal lines keep project strings as text', () => {
  const roadmap = ['</summary><script>', 'Check\n- fake task', 'Release #'].map(title => ({
    after: {
      title,
      context: '',
      at: { file: 'ROADMAP.md' },
      state: 'open',
      fields: { annotation: '[click](javascript:alert())\u001B[31mred' },
    },
  }));
  const report = { tasks: [], problems: [], roadmap };
  const markdown = renderText(report, { markdown: true });
  const tree = parseMarkdown(markdown);
  visit(tree, ['html', 'link'], node => assert.fail(`Unexpected ${node.type} in project text`));
  const headings = tree.children.filter(node => node.type === 'heading' && node.depth === 2);
  assert.deepEqual(headings.map(node => toString(node)), ['</summary><script>', 'Check - fake task', 'Release #']);
  for (const text of [markdown, renderText(report, { details: true })]) {
    assert.ok(!text.includes('\u001B[31mred'));
    assert.ok(!text.includes('\n- fake task'));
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
  assert.doesNotMatch(added, /<nav |<details class="(?:chapter|change)"|<summary>Task details/);
  assert.ok(added.includes('Check the result') && added.includes(`/blob/${refs.head}/${file}`));
  assert.ok(removed.includes('Removed') && removed.includes(`/blob/${refs.base}/${file}`));
  assert.ok(!removed.includes(`/blob/${refs.head}/${file}`));
});

test('a blocked task still reports a stalled prerequisite alongside its active dependency and child', async t => {
  const original = `tasks:
  - { id: A, type: task, title: Review, status: pending }
  - { id: B, type: task, title: Ship, status: pending, deps: [A, C] }
  - { id: C, type: task, title: Fix, status: completed }
  - { id: D, type: task, title: Test, status: pending, parent: B }
`;
  const base = plan(t, { '.diarium/tasks/tasks-demo.yml': original });
  const head = plan(t, { '.diarium/tasks/tasks-demo.yml': original.replace('completed', 'cancelled') });
  const report = await compare(base, head);
  assert.deepEqual(report.problems, []);
  const ship = report.tasks.find(change => change.after?.context === 'demo/B');
  assert.equal(ship?.before?.state, 'blocked');
  assert.equal(ship?.after?.state, 'blocked');
  assert.deepEqual(ship?.after?.fields['blockers'], ['demo/A']);
  assert.deepEqual(ship?.after?.fields['children'], ['demo/D']);
  assert.deepEqual(ship?.after?.fields['attention'], ['demo/C (cancelled)']);
});

test('reordering stalled dependencies and children leaves readiness reasons unchanged', async t => {
  const rows = [
    '  - { id: A, type: task, title: Review, status: cancelled }',
    '  - { id: B, type: task, title: Ship, status: pending, deps: [A, C] }',
    '  - { id: C, type: task, title: Fix, status: failed }',
    '  - { id: D, type: task, title: Test, status: deferred, parent: B }',
    '  - { id: E, type: task, title: Check, status: cancelled, parent: B }',
  ];
  const base = plan(t, { '.diarium/tasks/tasks-demo.yml': 'tasks:\n' + rows.join('\n') });
  const head = plan(t, { '.diarium/tasks/tasks-demo.yml': 'tasks:\n' + rows.toReversed().join('\n').replace('[A, C]', '[C, A]') });
  const report = await compare(base, head);
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.tasks, []);
});

test('linking and unlinking an existing roadmap differs from editing its contents', async t => {
  const path = 'sub/child/ROADMAP.md';
  const parent = { 'sub/ROADMAP.md': '[Child](child/ROADMAP.md)' };
  const link = '# Plan\n\n[Sub](./sub/ROADMAP.md)';
  const items = '- [ ] Check\n- [~] Ship';
  const linked = plan(t, { ...parent, 'ROADMAP.md': link, [path]: items });
  const unlinked = plan(t, { ...parent, 'ROADMAP.md': '# Plan', [path]: items });
  const emptied = plan(t, { ...parent, 'ROADMAP.md': link, [path]: '# Plan' });
  const source = { file: 'ROADMAP.md', line: 3 };
  const lost = await compare(linked, unlinked);
  const gained = await compare(unlinked, linked);
  const removed = await compare(linked, emptied);
  assert.deepEqual(lost.roadmap.map(change => change.before?.unlinked), [source, source]);
  assert.deepEqual(gained.roadmap.map(change => change.after?.unlinked), [source, source]);
  assert.deepEqual(removed.roadmap.map(change => change.before?.unlinked), [undefined, undefined]);
  const markdown = renderText(lost, { markdown: true });
  assert.match(markdown, /## No longer linked · `sub\/child\/ROADMAP.md`.*2 items left the comparison\. This does not establish deletion or completion\./s);
  assert.match(markdown, /^### Check$/m);
  assert.match(markdown, /^### Ship$/m);
  assert.match(renderText(gained, { summary: true }), /1 newly linked/);
  const data = comparisonData(lost, refs);
  assert.ok('summary' in data);
  assert.equal(data.summary.linkedPaths, 1);
  assert.deepEqual(data.roadmap, []);
  assert.equal(data.linkedPaths[0]?.action, 'unlinked');
  assert.equal(data.linkedPaths[0]?.items.length, 2);
});

test('a marked item without heading data cannot match a top-level checkbox', async t => {
  const base = plan(t, { 'ROADMAP.md': '## Package\n- [~] Ship' });
  const head = plan(t, { 'ROADMAP.md': '- [x] Ship' });
  const report = await compare(base, head);
  assert.deepEqual(report.roadmap.map(({ after, before }) => [before?.state, after?.state]), [
    ['[~]', undefined], [undefined, 'checked'],
  ]);
});

test('duplicate titles with distinct evidence keep the correct state transitions and citations', async t => {
  const base = plan(t, { 'ROADMAP.md': '- [ ] [Check](mac)\n- [x] [Check](linux)' });
  const head = plan(t, { 'ROADMAP.md': '- [ ] [Check](linux)\n- [x] [Check](mac)' });
  const report = await compare(base, head);
  assert.deepEqual(report.roadmap.map(({ after, before }) => [before?.state, after?.state, before?.at.line, after?.at.line]), [
    ['open', 'checked', 1, 2], ['checked', 'open', 2, 1],
  ]);
});

test('a checkbox with two indistinguishable predecessors does not imply either one was completed', async t => {
  const base = plan(t, { 'ROADMAP.md': '- [ ] Check\n- [ ] Check' });
  const head = plan(t, { 'ROADMAP.md': '- [x] Check' });
  const report = await compare(base, head);
  assert.deepEqual(report.roadmap.map(({ after, before }) => [before?.state, after?.state]), [
    ['open', undefined], ['open', undefined], [undefined, 'checked'],
  ]);
});

test('changing an issue reference below the title changes the checkbox evidence', async t => {
  const base = plan(t, { 'ROADMAP.md': '- [ ] Check\n\n  See #12' });
  const head = plan(t, { 'ROADMAP.md': '- [ ] Check\n\n  See #34' });
  const report = await compare(base, head);
  assert.deepEqual(report.roadmap[0]?.before?.fields['issue_refs'], ['#12']);
  assert.deepEqual(report.roadmap[0]?.after?.fields['issue_refs'], ['#34']);
});
