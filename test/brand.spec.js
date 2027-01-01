/**
 * brand.spec.js — the gate for the transcripts on diarie.dev.
 *
 * The page once paraphrased the ENOSTORE error. Readers need the exact
 * output, including the message that tells them how to fix the problem.
 *
 * So this file closes it the only way that stays true: it does not compare the page
 * against a string a human typed here. It builds a throwaway store, spawns the real
 * `cli.js` against it, and asserts the page's block IS that output — character for
 * character, including the exit code.
 *
 * Why spawn rather than call `doTheWork`: the `{error, code}` shape and the exit code
 * are produced at the CLI boundary, not in `doTheWork` (see test/cli.spec.js's
 * header). The page quotes the boundary, so the test must run the boundary.
 *
 * Why EQUALITY and not "contains": a false claim is added to a block, not instead of
 * it. Containment would pass happily beside an invented eighth line of stats. If this
 * goes red because a real new line was added to a block, the fix is to make the
 * fixture produce that line — never to relax the comparison.
 *
 * The brand page is NOT in the package `files`, and neither is this test — both are
 * repo-only. `npm test` runs it; the published tarball has neither.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { env } from 'node:process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import { isObject, isStringArray } from '@voxpelli/typed-utils';
import { computeStats, loadProject } from 'diarie';
import { build } from 'esbuild';
import { fromHtml } from 'hast-util-from-html';
import { load } from 'js-yaml';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

import { readExample } from '../brand/roadmap-reading.js';
import { TRACKER_DIRS } from '../lib/extensions/diarium/schema.js';

/** @import { TestContext } from 'node:test' */

/**
 * The page shows the VISIBLE posture (`diarium/`, "on the shelf"), so the fixture has
 * to be in that posture too — the ids the page prints carry no store name, but the
 * ENOSTORE sentence does. Indexing the pair is what test/** is exempted from
 * `no-indexed-tracker-dir` for: pinning one named form is the point here, and
 * `defaultTrackerDir(false)` would only prove the constant equals itself.
 */
const STORE = TRACKER_DIRS[0];

/** The package root — `test/`'s parent. */
const PKG = fileURLToPath(new URL('..', import.meta.url));
/** The real CLI, invoked exactly as a reader of the page would invoke it. */
const CLI = join(PKG, 'cli.js');
/** diarie.dev. */
const pages = ['index.html', 'brand-book.html', 'foundations.html', 'roadmaps.html'];

/**
 * The store behind the page's `ready` + `stats` transcript.
 *
 * Every number the page prints is a consequence of these seven rows: 2 ready (no
 * deps), 3 blocked (all waiting on the claim), 1 in-progress claim, 1 completed.
 *
 * 🚨 `updated` MUST STAY QUOTED. Unquoted, `2026-05-30` is a YAML *date*, js-yaml
 * hands back a Date object, and the loader — which accepts only strings — drops the
 * field. `stats` would then report `stale 0`, and the page's `stale 1` would become a
 * false claim this test blames on the page rather than on itself.
 *
 * The drop is no longer SILENT (`diarie-rdr`, fixed 2026-08-04): the loader warns
 * naming the consequence and tells you to add the quotes. So the quotes are no longer
 * a workaround for an invisible bug — they are just the correct way to write a date,
 * and getting it wrong now announces itself instead of skewing a number.
 */
const FIXTURE_YAML = `tasks:
  - id: proj-auth
    title: Add session auth
    status: pending
    type: task
    priority: high
  - id: proj-parser
    title: Harden YAML reader
    status: pending
    type: task
    priority: medium
  - id: proj-session
    title: Session store
    status: in_progress
    type: task
    priority: high
    updated: '2026-05-30'
  - id: proj-export
    title: Export command
    status: pending
    type: task
    priority: high
    deps: [proj-session]
  - id: proj-import
    title: Import command
    status: pending
    type: task
    priority: low
    deps: [proj-session]
  - id: proj-docs
    title: Write the docs
    status: pending
    type: task
    priority: low
    deps: [proj-session]
  - id: proj-init
    title: Init command
    status: completed
    type: task
    priority: medium
`;

/**
 * The path the ENOSTORE block passes to `--root`. It is quoted on the page, so it is
 * part of the sentence under test and cannot be swapped for a tmpdir.
 */
const NOWHERE = '/tmp/not-a-project';

/**
 * A temp dir that cleans itself up when the test ends.
 *
 * @param {TestContext} t
 * @returns {string}
 */
function tmpDir (t) {
  const dir = mkdtempSync(join(tmpdir(), 'diarie-brand-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Build a throwaway store holding one `tasks-<slug>.yml`.
 *
 * @param {TestContext} t
 * @param {string} slug  the id namespace the page prints (`backlog/proj-auth`)
 * @param {string} body
 * @returns {string} the root to point the CLI at
 */
function seedStore (t, slug, body) {
  const dir = tmpDir(t);
  mkdirSync(join(dir, STORE, 'tasks'), { recursive: true });
  writeFileSync(join(dir, STORE, 'tasks', `tasks-${slug}.yml`), body);
  return dir;
}

/**
 * Run the real CLI.
 *
 * The store is passed through the `DIARIUM_ROOT` seam rather than `--root` so the
 * argv is literally what the page shows after the `$` — `ready`, `stats`. The
 * ENOSTORE case is the exception: there the page shows `--root`, so it is passed.
 *
 * @param {string[]} argv
 * @param {string} [root]  empty/omitted = do not set the seam
 * @returns {{ code: number, out: string, err: string }}
 */
function run (argv, root) {
  const r = spawnSync('node', [CLI, ...argv], {
    cwd: PKG,
    // Ambient root variables stripped: the page's transcripts are the CLI's output for THIS
    // fixture, and a developer's exported `DIARIUM_ROOT` — or a stale `TASKS_ROOT`, which is
    // a hard EUSAGE — would silently make them the output for something else.
    env: {
      ...env, DIARIUM_ROOT: undefined, TASKS_ROOT: undefined, ...root ? { DIARIUM_ROOT: root } : {},
    },
    encoding: 'utf8',
  });
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

/** The page, read once. A missing page is a failure, never a skip. */
const html = readFileSync(join(PKG, 'brand', 'index.html'), 'utf8');

/**
 * Parse markup once, so attributes, nested highlighting, comments and HTML
 * entities have the same meaning as on the page.
 *
 * @param {string} source
 * @returns {string[]}
 */
function preBlocks (source) {
  /** @type {string[]} */
  const blocks = [];
  visit(fromHtml(source), 'element', node => {
    if (node.tagName !== 'pre') return;
    let text = '';
    visit(node, 'text', child => { text += child.value; });
    blocks.push(text.trim());
  });
  return blocks;
}

const roadmapGuide = readFileSync(join(PKG, 'brand/roadmaps.html'), 'utf8');

it('counts independent repositories in the pinned field notes and checks each citation', () => {
  const tree = fromHtml(roadmapGuide);
  const groups = new Map([['Three projects', 3], ['Two projects', 2], ['Individual examples', 1]]);
  const seen = new Set();
  /** @type {number|undefined} */
  let expected;
  let number = 0;
  visit(tree, 'element', node => {
    if (node.tagName === 'h3') expected = groups.get(toString(node));
    if (node.tagName === 'ol') assert.equal(node.properties['start'] ?? 1, number + 1);
    if (node.tagName !== 'li') return;
    number++;
    const sources = new Set();
    visit(node, 'element', link => {
      const { href } = link.properties;
      if (typeof href !== 'string' || href.startsWith('#')) return;
      const repo = /^(https:\/\/[^/]+\/[^/]+\/[^/]+)\/blob\/[a-f0-9]{40}\//.exec(href)?.[1];
      assert.ok(repo, href);
      sources.add(repo.toLowerCase());
    });
    assert.equal(sources.size, expected, toString(node));
    seen.add(sources.size);
    /** @type {string[]} */
    const references = [];
    visit(tree, 'element', link => {
      if (link.properties['href'] === '#' + String(node.properties['id'])) references.push(toString(link));
    });
    assert.deepEqual(references, [String(number)]);
  });
  assert.deepEqual(seen, new Set(groups.values()));
});

it('the static roadmap, browser reading and project checklist agree', async t => {
  const root = tmpDir(t);
  const tree = fromHtml(roadmapGuide);
  let sample = '';
  let counts = '';
  /** @type {string[]} */
  const rows = [];
  visit(tree, 'element', node => {
    if (node.tagName === 'textarea') sample = toString(node);
    if (node.properties['id'] === 'counts') counts = toString(node);
    const classes = node.properties['className'];
    if (Array.isArray(classes) && classes.includes('entry')) rows.push(toString(node));
  });
  const result = readExample(sample);
  assert.equal(counts, result.counts);
  assert.deepEqual(rows, [...result.tasks, ...result.outside].map(row =>
    String(row.line) + row.title + (row.section ?? '') + row.label));
  assert.deepEqual(result.tasks.map(row => row.line), [2, 3]);
  assert.deepEqual(result.outside.map(row => row.line), [4, 7]);

  writeFileSync(join(root, 'ROADMAP.md'), sample);
  const summary = computeStats(await loadProject({ root }));
  assert.deepEqual(summary.checklist, { total: 2, checked: 1, open: 1 });
  assert.deepEqual(summary.sections?.map(row => row.headings), [['Trail maps']]);
  assert.equal(readExample(sample.replace('- Check', '- [ ] Check')).counts, '2 open · 1 checked');
});

it('keeps tables, code and custom marks out of the browser count while citing their lines', () => {
  const result = readExample([
    '## Maps', '> - [x] Earlier', '', '~~~', '- [ ] Code', '~~~', '',
    '| Work |', '| --- |', '| [ ] Cell |', '', '- [~] Survey', '- [ ] Save',
  ].join('\n'));
  assert.equal(result.counts, '1 open · 1 checked');
  assert.equal(result.tasks[0]?.title, '[quoted] Earlier');
  assert.deepEqual(result.outside.map(row => row.line), [4, 8, 10, 12]);
  assert.equal(result.outside.at(-1)?.label, '[~] in progress');
});

it('shows a marked item once and keeps inline HTML on the same line as context', () => {
  const { outside } = readExample('- [~] Task <!--tag-->');
  assert.deepEqual(outside, [
    { line: 1, title: 'Task', label: '[~] in progress', kind: 'marked' },
    { line: 1, title: 'inline HTML', label: 'Context', kind: 'context' },
  ]);
});

it('checks the guide’s commands, linked roadmaps and both settings against the project reader', async t => {
  const root = tmpDir(t);
  const blocks = preBlocks(roadmapGuide);
  const settings = blocks.find(block => block.includes('"markerLabels"'));
  const selection = blocks.find(block => block.includes('"followLinks"'));
  const commands = blocks.find(block => block.startsWith('diarie how'));
  const named = blocks.find(block => block.startsWith('diarie ready TODO.md'));
  assert.ok(settings && selection && commands && named);
  mkdirSync(join(root, 'maps'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'ROADMAP.md'), '- [~] Water\n\n[Maps](maps/ROADMAP.md)');
  writeFileSync(join(root, 'maps/ROADMAP.md'), '- [ ] Trail');
  writeFileSync(join(root, 'docs/plan.md'), '- [ ] Plan');
  writeFileSync(join(root, 'TODO.md'), '- [ ] Gate\n\n[Maps](maps/ROADMAP.md)');
  for (const command of commands.split('\n')) {
    const result = run([...command.split(' ').slice(1), '--root', root]);
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /maps\/ROADMAP\.md/);
  }
  const config = join(root, 'diarie.config.json');
  writeFileSync(config, settings);
  const configured = await loadProject({ root });
  assert.match(configured.coverage[0]?.note ?? '', /1 × \[~\] “inapplicable” \(configured\)/);
  assert.equal(computeStats(configured).checklist?.open, 1);
  writeFileSync(config, selection);
  const limited = await loadProject({ root });
  assert.deepEqual(limited.items.map(item => item.title), ['Gate', 'Plan']);
  const explicit = run([...named.split(' ').slice(1), '--root', root]);
  assert.equal(explicit.code, 0, explicit.err);
  assert.match(explicit.out, /Open candidates \(3\)/);
});

const transcripts = preBlocks(html);

it('reads attributed blocks and text nodes, ignoring examples in comments', () => {
  const sample = '<!-- <pre>ignore</pre> --><pre tabindex="0"><span>&amp;lt;</span> &lt;x&gt; &#x26; &#39;</pre>';
  assert.deepEqual(preBlocks(sample), ["&lt; <x> & '"]);
});

for (const name of pages) {
  it(`${name} exposes the text of each code sample to assistive technology`, () => {
    const tree = fromHtml(readFileSync(join(PKG, 'brand', name), 'utf8'));
    let blocks = 0;
    visit(tree, 'element', (node, _, parent) => {
      if (node.tagName === 'pre') {
        blocks++;
        assert.ok(parent?.type === 'element' && parent.tagName === 'figure');
        const caption = parent.children.find(child => child.type === 'element' && child.tagName === 'figcaption');
        assert.ok(caption?.type === 'element' && caption.properties['id']);
        assert.deepEqual(node.properties['ariaLabelledBy'], [caption.properties['id']]);
        assert.equal(node.properties['role'], 'region');
        assert.equal(node.properties['tabIndex'], 0);
        assert.equal(parent.properties['tabIndex'], undefined);
      }
      if (node.properties['role'] !== 'img') return;
      visit(node, 'element', child => {
        assert.ok(!['pre', 'code'].includes(child.tagName), `role="img" hides ${child.tagName} at line ${child.position?.start.line}`);
      });
    });
    assert.ok(blocks, `no code samples in ${name}`);
  });
}

/**
 * The one block quoting a given command, or `undefined`.
 *
 * Located by content rather than by index: a designer reordering the sections must
 * not silently retarget an assertion at a different block.
 *
 * @param {string} needle
 * @returns {string | undefined}
 */
const blockQuoting = (needle) => transcripts.find(b => b.includes(needle));

/**
 * Seed the transcript fixture and run both commands the page quotes against it.
 *
 * @param {TestContext} t
 * @returns {{ ready: ReturnType<typeof run>, stats: ReturnType<typeof run>, root: string }}
 */
function realOutput (t) {
  const root = seedStore(t, 'backlog', FIXTURE_YAML);
  return { ready: run(['ready'], root), stats: run(['stats'], root), root };
}

describe('diarie.dev quotes the REAL `ready` + `stats` output (brand/index.html)', () => {
  // The transcript is ONE block on the page, so it is asserted as one string. Its two
  // halves are separated by a blank line, exactly as a terminal leaves them.

  it('the fixture behind the transcript is a healthy store — both commands exit 0, silently', (t) => {
    // If either exited non-zero, or the loader complained on stderr, the fixture is
    // malformed and every comparison below would be measuring the wrong thing.
    const { ready, stats } = realOutput(t);
    assert.deepEqual(
      { readyCode: ready.code, readyErr: ready.err, statsCode: stats.code, statsErr: stats.err },
      { readyCode: 0, readyErr: '', statsCode: 0, statsErr: '' }
    );
  });

  it('the in-progress claim is GENUINELY stale — the page says `stale 1`', (t) => {
    // Pinned separately because the failure mode is silent and the diff it produces is
    // misleading. Drop the quotes around `updated:` in FIXTURE_YAML and js-yaml returns
    // a Date, the loader drops the non-string field, `stale` falls to 0, and the block
    // comparison below fails on a line about statistics — pointing at the page, when the
    // fault is here. This assertion names the real cause first.
    const { root } = realOutput(t);
    const { out } = run(['stats', '--stale'], root);
    assert.match(out, /backlog\/proj-session/);
  });

  it('the page carries a block quoting `$ diarie ready`', () => {
    assert.notEqual(blockQuoting('$ diarie ready\n'), undefined,
      'no <pre> on diarie.dev quotes `diarie ready` — if the block moved, retarget this test; if it went away, so did the claim');
  });

  it('...and that block is CHARACTER-FOR-CHARACTER what the CLI prints', (t) => {
    const { ready, stats } = realOutput(t);
    const expected = [
      `$ diarie ready\n${ready.out.trimEnd()}`,
      `$ diarie stats\n${stats.out.trimEnd()}`,
    ].join('\n\n');
    assert.equal(blockQuoting('$ diarie ready\n'), expected);
  });
});

describe('diarie.dev quotes the REAL answers for a roadmap and for `reconcile`', () => {
  const ROADMAP = '# Roadmap\n\n## Next\n\n- [x] Read the config file\n- [ ] Session auth\n- [ ] Export to CSV\n\n## Later\n\n- [ ] Dark mode\n';
  const DRIFTED = `tasks:
  - id: proj-session
    title: Session store
    status: in_progress
    type: task
  - id: proj-auth
    title: Add session auth
    status: completed
    type: task
    deps: [proj-session]
`;

  it('the roadmap block is what `ready` and `stats --sections` print', (t) => {
    const root = tmpDir(t);
    writeFileSync(join(root, 'ROADMAP.md'), ROADMAP);
    const ready = run(['ready'], root);
    const stats = run(['stats', '--sections'], root);
    assert.deepEqual([ready.code, ready.err, stats.code, stats.err], [0, '', 0, '']);
    assert.equal(
      blockQuoting('Open candidates'),
      `$ diarie ready\n${ready.out.trimEnd()}\n\n$ diarie stats --sections\n${stats.out.trimEnd()}`
    );
  });

  it('the `reconcile` block is what it prints', (t) => {
    const { code, err, out } = run(['reconcile'], seedStore(t, 'backlog', DRIFTED));
    assert.deepEqual([code, err], [0, '']);
    assert.equal(blockQuoting('$ diarie reconcile\n'), `$ diarie reconcile\n${out.trimEnd()}`);
  });
});

describe('the command reference on diarie.dev matches the CLI', () => {
  const entries = [...html.matchAll(/<dt>diarie ([a-z]+)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)];

  it('lists every command, and no other, in the order of `--help`', () => {
    const { out } = run(['--help']);
    const real = [...(out.split('  Commands\n')[1]?.split('\n\n')[0] ?? '').matchAll(/^ {4}([a-z]+) /gm)].map(m => m[1]);
    assert.ok(real.length > 0, 'found no commands in `diarie --help`');
    assert.deepEqual(entries.map(m => m[1]), real);
  });

  it('names only flags that the command has', () => {
    for (const [, name = '', text = ''] of entries) {
      const { out } = run([name, '--help']);
      for (const [flag] of text.matchAll(/--[a-z-]+/g)) {
        assert.ok(out.includes(flag), `\`diarie ${name}\` has no ${flag}`);
      }
    }
  });
});

describe('diarie.dev quotes the REAL ENOSTORE answer — the sentence this tool exists for', () => {
  // The page had a PARAPHRASE here once. ENOSTORE is the one error a caller must never
  // mistake for an empty backlog, so an approximate rendering of it on the front page is
  // the founding defect wearing a stylesheet.

  it(`${NOWHERE} does not exist — otherwise this whole suite tests nothing`, () => {
    assert.equal(existsSync(NOWHERE), false,
      `${NOWHERE} exists on this machine; the page's ENOSTORE example is not reproducible here`);
  });

  it('the missing store exits 1 (InputError), not 0 and not the reserved 2', () => {
    assert.equal(run(['ready', '--json', '--root', NOWHERE]).code, 1);
  });

  it('the answer is on STDOUT, never whispered to the stderr callers discard', () => {
    const { err, out } = run(['ready', '--json', '--root', NOWHERE]);
    assert.equal(JSON.parse(out).code, 'ENOSTORE');
    assert.doesNotMatch(err, /ENOSTORE/);
  });

  it('the page carries a block quoting the missing-store invocation', () => {
    assert.notEqual(blockQuoting(`$ diarie ready --json --root ${NOWHERE}`), undefined,
      'no <pre> on diarie.dev quotes the ENOSTORE example');
  });

  it('...and that block is the real JSON and the real exit code, verbatim', () => {
    const { code, out } = run(['ready', '--json', '--root', NOWHERE]);
    // `$ echo $?` is the shell's, not diarie's — but the number after it is diarie's, so
    // it is interpolated from the spawn rather than typed. A CLI that started exiting 2
    // here would fail this comparison instead of quietly agreeing with a stale page.
    const expected = `$ diarie ready --json --root ${NOWHERE}\n${out.trimEnd()}\n$ echo $?\n${code}`;
    assert.equal(blockQuoting(`$ diarie ready --json --root ${NOWHERE}`), expected);
  });
});

describe('the library snippet on diarie.dev actually RUNS', () => {
  // "A library with a bin" is a claim about the public `exports` map, and the snippet
  // spells out the project-level public API and the mixed-source result shape.
  // A reader copy-pastes this; so does the test.

  const SNIPPET_KEY = "import { computeReady, loadProject } from 'diarie'";
  /** The one token the page cannot supply — everything else is executed as written. */
  const PLACEHOLDER = "'/path/to/project'";

  it('the page carries the import snippet', () => {
    assert.notEqual(blockQuoting(SNIPPET_KEY), undefined,
      'no <pre> on diarie.dev shows the library import');
  });

  it('...and running it verbatim against a real store yields the partitions it names', (t) => {
    const snippet = blockQuoting(SNIPPET_KEY) ?? '';
    assert.ok(snippet.includes(PLACEHOLDER), `the snippet no longer says ${PLACEHOLDER}; this test substitutes it for a real root`);

    const root = seedStore(t, 'backlog', FIXTURE_YAML);
    writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Candidate\n', 'utf8');
    // The assertion runs INSIDE the snippet's own scope, on the very bindings it
    // destructures — an outer check could only re-derive them and prove nothing about
    // the names the page told the reader to use.
    const script = snippet.replace(PLACEHOLDER, JSON.stringify(root)) +
      '\nconst got = [ready.length, blocked.length, needsAttention.length].join()\n' +
      "\nif (got !== '2,3,0') throw new Error('the three partitions came back ' + got)\n";
    const r = spawnSync('node', ['--input-type=module', '-e', script], { cwd: PKG, encoding: 'utf8' });
    assert.equal(r.status, 0, `the page's own snippet failed:\n${r.stderr}`);
  });
});

describe('the YAML specimen on diarie.dev is a store `validate` accepts', () => {
  // The page shows a `tasks-backlog.yml` excerpt captioned as a specimen — an implicit
  // claim that this is the shape diarie reads. An excerpt cannot be run as-is (its
  // `deps:` names a row the page had no room to show), so the test supplies exactly that
  // one missing row and nothing else: whatever else is wrong with the specimen, this
  // still catches it.

  const SPECIMEN_KEY = 'tasks:\n  - id: proj-auth';
  const MISSING_DEP = '  - id: proj-session\n    title: the row the excerpt refers to\n    status: pending\n    type: task\n';

  it('the page carries a tasks-*.yml specimen block', () => {
    assert.notEqual(blockQuoting(SPECIMEN_KEY), undefined,
      'no <pre> on diarie.dev shows the task YAML specimen');
  });

  it('...and validate exits 0 on it (it parses, and every field is in the vocabulary)', (t) => {
    const specimen = blockQuoting(SPECIMEN_KEY) ?? '';
    const root = seedStore(t, 'backlog', `${specimen}\n${MISSING_DEP}`);
    const { code, out } = run(['validate'], root);
    assert.equal(code, 0, `validate rejected the page's own specimen:\n${out}`);
  });
});

it('Pages rebuilds when any local input to the browser reader changes', async () => {
  const workflow = load(readFileSync(join(PKG, '.github/workflows/pages.yml'), 'utf8'));
  assert.ok(isObject(workflow) && isObject(workflow['on']) && isObject(workflow['on']['push']));
  const { paths } = workflow['on']['push'];
  assert.ok(isStringArray(paths));
  const { metafile } = await build({
    absWorkingDir: PKG,
    entryPoints: ['brand/roadmap-reader.js'],
    platform: 'browser',
    bundle: true,
    write: false,
    metafile: true,
  });
  for (const path of Object.keys(metafile.inputs)) {
    if (path.startsWith('node_modules/')) continue;
    assert.ok(paths.some(pattern => matchesGlob(path, pattern)), `No Pages trigger for ${path}`);
  }
});
