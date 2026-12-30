/**
 * Unit tests for the ready walk (computeReady / computeStats / nsId).
 *
 * Pure functions tested with inline task arrays — no file IO.
 *
 * Imported by package name, not by relative path: these assert the *published*
 * contract (`exports["."]`), which is the thing that ships. A self-reference
 * resolves through `exports` under moduleResolution node16.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  computeReady, computeStats, lintTasks, nsId,
} from 'diarie';

/**
 * @import { GlobalId, Priority, Status, TaskType } from 'diarie'
 * @import { Task } from '../lib/extensions/diarium/store/load-tasks.js'
 */

/**
 * Mint a fixture id through the production authority.
 *
 * @param {string} id
 * @returns {GlobalId}
 */
const gid = id => nsId(id, 'fixture');

/**
 * A LOADED task, as `loadTasks` would hand it to the walk.
 *
 * `deps` is required on `Task` (the loader always sets it, empty or not), so a fixture
 * that omits it is not a thing the walk can ever receive. Defaulting it here keeps the
 * cases readable without lying about the type.
 *
 * @param {object} row
 * @param {string} row.id
 * @param {Status} row.status
 * @param {TaskType} [row.type]
 * @param {Priority} [row.priority]
 * @param {string[]} [row.deps]
 * @param {string} [row.parent]
 * @param {string[]} [row.labels]
 * @param {string} [row.updated]
 * @returns {Task}
 */
const task = ({ deps = [], id, parent, ...rest }) => {
  const { labels, priority, status, type, updated } = rest;
  return {
    id: gid(id),
    status,
    deps: deps.map(dep => gid(dep)),
    ...(type === undefined ? {} : { type }),
    ...(priority === undefined ? {} : { priority }),
    ...(labels === undefined ? {} : { labels }),
    ...(updated === undefined ? {} : { updated }),
    ...(parent === undefined ? {} : { parent: gid(parent) }),
  };
};

/**
 * A DELIBERATELY malformed row.
 *
 * The robustness cases feed the walk values the schema forbids — that is their whole
 * point, and they cannot be built by `task()` because `task()` requires a status. This
 * helper constructs the otherwise-valid row while deliberately omitting that field.
 *
 * @param {Record<string, unknown>} row
 * @returns {Task}
 */
/**
 * @param {{
 *   id: string,
 *   title?: string,
 *   type?: TaskType,
 *   deps: string[],
 *   parent?: string
 * }} row
 * @returns {Task}
 */
const bad = ({ deps, id, parent, title, type }) => ({
  id: gid(id),
  deps: deps.map(dep => gid(dep)),
  ...(title === undefined ? {} : { title }),
  ...(type === undefined ? {} : { type }),
  ...(parent === undefined ? {} : { parent: gid(parent) }),
});

describe('computeReady', () => {
  it('pending with no deps is ready', () => {
    assert.equal(computeReady([task({ id: 'T-1', status: 'pending', type: 'task' })]).ready.length, 1);
  });

  it('counts duplicate IDs by occurrence even if a caller reuses the same object', () => {
    const pre = task({ id: 'check', status: 'pending', type: 'task' });
    const ship = task({ id: 'ship', status: 'pending', type: 'task', deps: ['check'] });
    for (const duplicate of [pre, { ...pre }]) {
      const tasks = [pre, duplicate, ship];
      const result = computeReady(tasks);
      assert.deepEqual(result.ready, []);
      assert.deepEqual(result.blocked, []);
      assert.deepEqual(result.needsAttention.map(row => row.reason), ['duplicate id', 'duplicate id', gid('check') + ' (duplicate)']);
      assert.equal(computeStats(tasks).ready, 0);
    }
    const done = task({ id: 'check', status: 'completed', type: 'task' });
    assert.deepEqual(computeReady([done, done, ship]).ready, []);
    assert.deepEqual(computeReady([done, ship]).ready, [ship]);
  });

  it('pending whose only dep is completed is ready', () => {
    assert.ok(computeReady([
      task({ id: 'T-1', status: 'completed', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]).ready.some(t => t.id === gid('T-2')));
  });

  it('pending dep blocks (T-2 blocked, not ready)', () => {
    const r = computeReady([
      task({ id: 'T-1', status: 'pending', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]);
    assert.ok(r.blocked.some(t => t.id === gid('T-2')) &&
      !r.ready.some(t => t.id === gid('T-2')));
  });

  it('blocked task records its blocker id', () => {
    const r = computeReady([
      task({ id: 'T-1', status: 'pending', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]);
    /** @satisfies {GlobalId[]|undefined} */
    const blockers = r.blocked.find(t => t.id === gid('T-2'))?.blockers;
    assert.deepEqual(blockers, [gid('T-1')]);
  });

  it('in_progress dep blocks', () => {
    assert.ok(computeReady([
      task({ id: 'T-1', status: 'in_progress', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]).blocked.some(t => t.id === gid('T-2')));
  });

  it('failed dep → needs attention, not ready/blocked', () => {
    const r = computeReady([
      task({ id: 'T-1', status: 'failed', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]);
    assert.ok(r.needsAttention.some(t => t.id === gid('T-2')) &&
      !r.ready.length && !r.blocked.length);
  });

  it('deferred dep → needs attention, not ready/blocked (deferred never resolves a dep)', () => {
    const r = computeReady([
      task({ id: 'T-1', status: 'deferred', type: 'task' }),
      task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-1'] }),
    ]);
    assert.ok(r.needsAttention.some(t => t.id === gid('T-2') && t.reason.includes('deferred')) &&
      !r.ready.length && !r.blocked.length);
  });

  it('a deferred task is never ready (only pending is)', () => {
    assert.equal(computeReady([task({ id: 'T-1', status: 'deferred', type: 'task' })]).ready.length, 0);
  });

  it('missing dep → needs attention', () => {
    assert.ok(computeReady([task({ id: 'T-2', status: 'pending', type: 'task', deps: ['T-99'] })]).needsAttention.some(t => t.reason.includes('missing')));
  });

  it('in_progress task is not ready (only pending is)', () => {
    assert.equal(computeReady([task({ id: 'T-1', status: 'in_progress', type: 'task' })]).ready.length, 0);
  });

  it('ready is sorted by priority (critical before low)', () => {
    const r = computeReady([
      task({ id: 'T-low', status: 'pending', type: 'task', priority: 'low' }),
      task({ id: 'T-crit', status: 'pending', type: 'task', priority: 'critical' }),
    ]);
    assert.equal(r.ready[0]?.id, gid('T-crit'));
  });
});

describe('computeReady — type gate (decision vp-beads-etm)', () => {
  it('a pending doc is never ready', () => {
    assert.equal(computeReady([task({ id: 'D-1', status: 'pending', type: 'doc' })]).ready.length, 0);
  });

  it('a pending decision is never ready', () => {
    assert.equal(computeReady([task({ id: 'DEC-1', status: 'pending', type: 'decision' })]).ready.length, 0);
  });

  it('a pending milestone is never ready', () => {
    assert.equal(computeReady([task({ id: 'M-1', status: 'pending', type: 'milestone' })]).ready.length, 0);
  });

  it('a pending doc is never blocked or needs-attention either — it is simply excluded', () => {
    const r = computeReady([task({ id: 'D-1', status: 'pending', type: 'doc', deps: ['T-99'] })]);
    assert.ok(r.ready.length === 0 && r.blocked.length === 0 && r.needsAttention.length === 0);
  });

  it('a pending task is unaffected by sibling non-task items in the same list', () => {
    const r = computeReady([
      task({ id: 'T-1', status: 'pending', type: 'task' }),
      task({ id: 'D-1', status: 'pending', type: 'doc' }),
      task({ id: 'M-1', status: 'pending', type: 'milestone' }),
    ]);
    assert.ok(r.ready.length === 1 && r.ready[0]?.id === gid('T-1'));
  });
});

// These cover the RULE. They cannot cover the bug that made the rule necessary: the
// half-globalized `parent` in loadTasks. Inline arrays let the author write `id` and
// `parent` in one consistent id-space by hand — exactly the coherence the real loader was
// failing to provide. So every assertion below WOULD STAY GREEN against a tracker that
// still hands out a raw `parent` and therefore still offers every epic as work. Verified
// by mutation, not assumed. The regression guard lives in cli.spec.js, which goes through
// loadTasks and a real store on disk. Do not move it here.
describe('computeReady — containers (vp-beads-epc)', () => {
  it('a parent with an OPEN child is not ready — it is blocked BY that child', () => {
    const r = computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'pending', type: 'task', parent: 'P' }),
    ]);
    assert.ok(!r.ready.some(t => t.id === gid('P')) &&
      r.blocked.find(t => t.id === gid('P'))?.children?.includes(gid('C')) === true);
  });

  it('the CHILD stays ready (you work the children, not the container)', () => {
    assert.ok(computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'pending', type: 'task', parent: 'P' }),
    ]).ready.some(t => t.id === gid('C')));
  });

  it('children go in `children`, never in `blockers` (a dep must FINISH FIRST; a child is CONTAINED)', () => {
    const p = computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'pending', type: 'task', parent: 'P' }),
    ]).blocked.find(t => t.id === gid('P'));
    assert.ok(p?.blockers.length === 0 && p?.children?.length === 1);
  });

  it('a parent whose children are ALL completed is ready again (only OPEN children contain work)', () => {
    assert.ok(computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'completed', type: 'task', parent: 'P' }),
    ]).ready.some(t => t.id === gid('P')));
  });

  // The DECLARATIVE predicate, isolated from the structural one. In the live store these
  // two always co-occur (vp-beads-l9i is epic-labelled AND has open children), so a fix
  // that never implements this check would still look correct there.
  it('an `epic`-labelled task with NO children is never ready — it needs attention', () => {
    const r = computeReady([task({ id: 'E', status: 'pending', type: 'task', labels: ['epic'] })]);
    assert.ok(r.ready.length === 0 && /no open children/.test(r.needsAttention[0]?.reason ?? ''));
  });

  it('an `epic`-labelled task whose children are all completed still is not ready (close it, do not work it)', () => {
    const r = computeReady([
      task({ id: 'E', status: 'pending', type: 'task', labels: ['epic'] }),
      task({ id: 'C', status: 'completed', type: 'task', parent: 'E' }),
    ]);
    assert.ok(!r.ready.some(t => t.id === gid('E')) &&
      r.needsAttention.some(t => t.id === gid('E')));
  });

  it('an in_progress child still counts as OPEN (a claimed child is not a finished one)', () => {
    assert.ok(computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'in_progress', type: 'task', parent: 'P' }),
    ]).blocked.some(t => t.id === gid('P')));
  });

  it('a task can be blocked by deps AND by children at once, reported separately', () => {
    const p = computeReady([
      task({ id: 'D', status: 'pending', type: 'task' }),
      task({ id: 'P', status: 'pending', type: 'task', deps: ['D'] }),
      task({ id: 'C', status: 'pending', type: 'task', parent: 'P' }),
    ]).blocked.find(t => t.id === gid('P'));
    assert.ok(p?.blockers.includes(gid('D')) === true &&
      p?.children?.includes(gid('C')) === true);
  });

  it('a CANCELLED child does not entomb its parent in `blocked` — it needs a human, like a cancelled DEP', () => {
    const r = computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'C', status: 'cancelled', type: 'task', parent: 'P' }),
    ]);
    // The bug this pins: "open child" was once `status !== 'completed'`, which swept the
    // terminal statuses into ACTIVE and left the parent blocked forever, by a dead child,
    // in the bucket nobody reads. A cancelled DEP had always routed to needsAttention.
    assert.ok(!r.blocked.some(t => t.id === gid('P')) &&
      r.needsAttention.some(t => t.id === gid('P') && /cancelled/.test(t.reason)));
  });

  it('a MILESTONE child never blocks its parent (it is never worked, so it never completes)', () => {
    const r = computeReady([
      task({ id: 'P', status: 'pending', type: 'task' }),
      task({ id: 'M', status: 'pending', type: 'milestone', parent: 'P' }),
    ]);
    // A milestone lives in tasks-*.yml (unlike a decision), has "no effort, no assignment",
    // and therefore never reaches `completed`. Counting it as an open child would have held
    // its parent hostage forever.
    assert.ok(r.ready.some(t => t.id === gid('P')));
  });

  it('a DANGLING parent surfaces the child (the tripwire for an id-space divergence)', () => {
    const r = computeReady([task({ id: 'C', status: 'pending', type: 'task', parent: 'NOPE' })]);
    // If `id` and `parent` ever fall into different id-spaces again, EVERY parent dangles
    // and every row lands here at once — instead of every epic silently becoming workable.
    assert.ok(!r.ready.some(t => t.id === gid('C')) &&
      r.needsAttention.some(t => /parent fixture\/NOPE \(missing\)/.test(t.reason)));
  });
});

describe('computeStats', () => {
  const tasks = [
    task({ id: 'T-1', status: 'completed', type: 'task', priority: 'high' }),
    task({ id: 'T-2', status: 'pending', type: 'task', labels: ['bug'], priority: 'medium' }),
    task({ id: 'T-3', status: 'pending', type: 'task', priority: 'low', deps: ['T-2'] }),
    task({ id: 'T-4', status: 'in_progress', type: 'task', labels: ['feature'], priority: 'high', updated: '2026-01-01' }),
  ];
  /**
   * @satisfies {{
   *   byStatus: Record<Status, number>,
   *   byPriority: Record<Priority, number>,
   *   byType: Record<TaskType, number>,
   *   stale: GlobalId[],
   *   malformedDates: GlobalId[]
   * }}
   */
  const s = computeStats(tasks, 30, new Date('2026-06-09T00:00:00Z'));

  it('stats total counts all tasks', () => {
    assert.equal(s.total, 4);
  });

  it('stats byStatus tallies', () => {
    assert.ok(s.byStatus['pending'] === 2 && s.byStatus['completed'] === 1 && s.byStatus['in_progress'] === 1);
  });

  it('stats ready counts only unblocked pending', () => {
    assert.equal(s.ready, 1); // T-2 ready, T-3 blocked by T-2
  });

  it('stats blocked counts blocked pending', () => {
    assert.equal(s.blocked, 1);
  });

  it('stats flags an old in_progress task as stale', () => {
    assert.ok(s.stale.includes(gid('T-4')));
  });

  it('stats does not flag a recent task as stale', () => {
    assert.ok(!computeStats(tasks, 30, new Date('2026-01-15T00:00:00Z')).stale.includes(gid('T-4')));
  });
});

/**
 * THE PIN THE COMMENTS CLAIMED EXISTED.
 *
 * Both functions are published (`exports["."]`), so their key order is a consumer-visible
 * contract — and `stats --json` spreads `computeStats`'s result straight onto stdout, which
 * makes the literal's order the BYTES a machine reads. Both were silently alphabetised on this
 * branch while `lib/commands/stats.js` went on describing the documented order as "PINNED",
 * and 444 tests stayed green: every assertion read keys BY NAME, which is exactly the access
 * pattern that cannot see a reorder.
 *
 * `deepEqual` on `Object.keys`, not `assert.ok(...includes)` — order is the whole subject, and
 * a membership check is the narrower question that would report success on the broken output.
 */
describe('computeStats — the pinned key order', () => {
  it('emits total first, then ready and blocked, then the detail', () => {
    assert.deepEqual(
      Object.keys(computeStats([task({ id: 'T-1', status: 'pending', type: 'task' })])),
      ['total', 'ready', 'blocked', 'stale', 'malformedDates', 'byStatus', 'byPriority', 'byType', 'needsAttention']
    );
  });

  it('matches the shape the command header documents', () => {
    // The header in `lib/commands/stats.js` IS the contract; if this ever disagrees, one of
    // the two is lying and the comment has no gate of its own.
    const documented = '{total, ready, blocked, stale[], malformedDates[], byStatus, byPriority, byType, needsAttention}';
    const actual = `{${Object.keys(computeStats([])).map(k => (k === 'stale' || k === 'malformedDates' ? `${k}[]` : k)).join(', ')}}`;

    assert.equal(actual, documented);
  });
});

describe('computeReady — the pinned key order', () => {
  it('emits ready first — the answer the caller came for', () => {
    assert.deepEqual(
      Object.keys(computeReady([task({ id: 'T-1', status: 'pending', type: 'task' })])),
      ['ready', 'blocked', 'needsAttention']
    );
  });
});

describe('computeStats — robustness', () => {
  it('uses the same calendar and clock rules for validation and staleness', () => {
    const now = new Date('2024-03-01T00:00:00Z');
    for (const updated of ['2026-02-29', '2020-04-31T12:00Z', '01/02/2023', '2023-01-01junk', '2023-01-01T01:00:00', '']) {
      const row = task({ id: 'check', type: 'task', status: 'in_progress', updated });
      const { errors } = lintTasks([{ name: 'fixture', tasks: [{ ...row, id: 'check', title: 'Build' }] }]);
      assert.ok(errors.some(message => message.includes('invalid updated')), updated);
      const stats = computeStats([row], 1, now);
      assert.deepEqual(stats.malformedDates, [row.id], updated);
      assert.deepEqual(stats.stale, [], updated);
    }
    for (const [updated, stale] of /** @type {const} */ ([
      ['2024-02-29', false], ['2024-02-29T00:00Z', false],
      ['2024-02-29T00:15:00+01:00', true], ['2024-02-28T23:15:00.123-01:00', false],
    ])) {
      const row = task({ id: 'check', type: 'task', status: 'in_progress', updated });
      const stats = computeStats([row], 1, now);
      assert.deepEqual(stats.malformedDates, [], updated);
      assert.deepEqual(stats.stale, stale ? [row.id] : [], updated);
    }
  });

  it('a malformed updated date lands in malformedDates, not stale', () => {
    const s = computeStats([task({ id: 'T-x', status: 'in_progress', updated: 'yesterday' })], 30, new Date('2026-06-09T00:00:00Z'));
    assert.ok(s.malformedDates.includes(gid('T-x')) && !s.stale.includes(gid('T-x')));
  });

  it('a prototype-name status does not pollute byStatus', () => {
    // Mutate after construction: the fixture starts type-correct, then models the
    // prototype-name value the runtime boundary must survive.
    const malformed = task({ id: 'T-x', status: 'pending', type: 'task', priority: 'medium' });
    Reflect.set(malformed, 'status', 'toString');
    const s = computeStats([malformed], 30, new Date('2026-06-09T00:00:00Z'));
    assert.ok(!('toString' in s.byStatus));
  });
});

describe('nsId', () => {
  it('nsId namespaces a bare id', () => {
    assert.equal(nsId('T-1', 'alpha'), 'alpha/T-1');
  });

  it('nsId passes through a slug-qualified id', () => {
    assert.equal(nsId('beta/T-2', 'alpha'), 'beta/T-2');
  });

  it('nsId stringifies a numeric id', () => {
    assert.equal(nsId(1, 'alpha'), 'alpha/1');
  });
});

describe('computeReady — cross-file & self-cycle', () => {
  it('a cross-file (slug/id) dep on a completed task is ready', () => {
    assert.ok(computeReady([
      task({ id: 'a/T-1', status: 'completed', type: 'task' }),
      task({ id: 'b/T-2', status: 'pending', type: 'task', deps: ['a/T-1'] }),
    ]).ready.some(t => t.id === 'b/T-2'));
  });

  it('a self-dependent task is blocked, not ready (no infinite loop)', () => {
    const r = computeReady([task({ id: 'a/T-1', status: 'pending', type: 'task', deps: ['a/T-1'] })]);
    assert.ok(r.blocked.some(t => t.id === 'a/T-1') && !r.ready.length);
  });
});

describe('a row with NO USABLE STATUS is surfaced, not dropped', () => {
  // The loader omits `status` when the YAML said something the schema does not know, so
  // `undefined` here is exactly what a real store produces for `status: totally-bogus`.
  // These assert on `computeReady` DIRECTLY, which is what the CLI-level `--strict` cases
  // cannot do: there the loader's warning and this attention entry both force exit 2, so a
  // green exit code cannot tell you which route produced it.

  it('lands in needsAttention rather than in no partition at all', () => {
    const r = computeReady([bad({ id: 'backlog/T-1', title: 'no usable status', type: 'task', deps: [] })]);

    assert.equal(r.ready.length, 0);
    assert.equal(r.blocked.length, 0);
    assert.equal(r.needsAttention.length, 1);
    // The REASON must name the field and the consequence — a guard that drops must report.
    assert.match(r.needsAttention[0]?.reason ?? '', /status/);
  });

  it('does NOT surface a non-task type, which is excluded silently and correctly', () => {
    // The gate that keeps the type model intact: a decision is not work whatever its status
    // says, so a broken one must not appear in a partition that only describes work. Without
    // this, the fix above would have quietly widened needsAttention to every record type.
    const r = computeReady([bad({ id: 'backlog/D-1', title: 'a decision', type: 'decision', deps: [] })]);

    assert.equal(r.needsAttention.length, 0);
    assert.equal(r.ready.length, 0);
  });

  it('an UNKNOWN type with no status is still surfaced — we cannot tell it is not work', () => {
    const r = computeReady([bad({ id: 'backlog/T-2', title: 'neither field usable', deps: [] })]);

    assert.equal(r.needsAttention.length, 1);
  });

  it('a valid row beside it is unaffected', () => {
    // Falsification for the three above: if the new branch swallowed the loop, this goes red.
    const r = computeReady([
      bad({ id: 'backlog/T-1', title: 'no usable status', type: 'task', deps: [] }),
      task({ id: 'T-2', status: 'pending', type: 'task' }),
    ]);

    assert.equal(r.ready.length, 1);
    assert.equal(r.ready[0]?.id, gid('T-2'));
  });

  it('renders as a WORD in a blocker line, never as an empty parenthesis', () => {
    // `${undefined}` would print "undefined" and an empty string would print `T-1 ()`, where
    // the parenthesis is the only evidence anything is wrong. A stalled CHILD is the path that
    // interpolates a status, so the parent's line is where this shows.
    const r = computeReady([
      task({ id: 'T-1', status: 'pending', type: 'task' }),
      bad({ id: 'backlog/T-2', title: 'child with no usable status', type: 'task', parent: 'backlog/T-1', deps: [] }),
    ]);

    const line = JSON.stringify(r);
    assert.doesNotMatch(line, /\(undefined\)/);
    assert.doesNotMatch(line, /\(\)/);
  });
});
