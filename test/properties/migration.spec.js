import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hasOwn } from '@voxpelli/typed-utils';
import * as fc from 'fast-check';

import { STATUS_MAP, TYPE_MAP } from '../../lib/extensions/diarium/migrate/bd-map.js';
import { projectLive, splitBody } from '../../lib/extensions/diarium/migrate/bootstrap.js';
import { propertyParameters } from './helpers/fast-check.js';

/** @import { BdIssue } from '../../lib/extensions/diarium/migrate/bd-map.js' */

const generatedIssue = fc.record({
  id: fc.stringMatching(/^P-[A-Z0-9]{1,5}$/),
  dependency: fc.stringMatching(/^P-[A-Z0-9]{1,5}$/),
  status: fc.constantFrom('open', 'in_progress', 'deferred'),
  issueType: fc.constantFrom(...Object.keys(TYPE_MAP)),
  priority: fc.integer({ min: 0, max: 4 }),
  title: fc.string(),
  labels: fc.array(fc.string({ minLength: 1 }), { maxLength: 3 }),
});

test('shipping migration conserves live task identity and edges', async () => {
  await fc.assert(fc.property(
    generatedIssue,
    generated => {
      const issue = /** @satisfies {BdIssue} */ ({
        id: generated.id,
        title: generated.title,
        status: generated.status,
        issue_type: generated.issueType,
        priority: generated.priority,
        labels: generated.labels,
        dependencies: [{
          depends_on_id: generated.dependency,
          type: 'blocks',
        }],
      });
      /** @type {string[]} */
      const droppedEdges = [];
      const mapped = hasOwn(TYPE_MAP, generated.issueType)
        ? TYPE_MAP[generated.issueType]
        : undefined;
      assert.ok(mapped);

      const row = projectLive(
        issue,
        new Set([generated.id, generated.dependency]),
        droppedEdges
      );

      assert.equal(row.id, generated.id);
      assert.equal(
        row.status,
        generated.status === 'deferred' ? 'deferred' : STATUS_MAP[generated.status]
      );
      assert.equal(row.type, mapped.type);
      assert.deepEqual(row.deps, [generated.dependency]);
      assert.deepEqual(droppedEdges, []);
    }
  ), propertyParameters());
});

test('example headings and list markers inside fences stay literal', async () => {
  const example = fc.array(fc.constantFrom(
    '- first', '1. second', '## Notes', '## Acceptance Criteria', '  * nested', 'x = "\\n"', '', '[x] done'
  ), { minLength: 1, maxLength: 8 });
  await fc.assert(fc.property(
    fc.constantFrom('```', '~~~', '````'), fc.constantFrom('- ', '* ', '1. '), example,
    (fence, marker, content) => {
      const code = [fence + 'md', ...content, fence];
      const indent = ' '.repeat(marker.length);
      const markdown = ['## Acceptance Criteria', marker + 'Render', ...code.map(line => indent + line), marker + 'Ship'].join('\r\n');
      const issue = { id: 'a', title: 'Release', status: 'open', issue_type: 'task', description: markdown };
      const row = projectLive(issue, new Set(['a']), []);
      assert.deepEqual(row.acceptance_criteria, [['Render', ...code].join('\n'), 'Ship']);
    }
  ), propertyParameters());
});

test('only an exported, closed target can be dropped as resolved', async () => {
  await fc.assert(fc.property(
    fc.constantFrom('blocks', 'parent-child'), fc.boolean(), fc.boolean(),
    (type, exported, open) => {
      const issue = {
        id: 'a',
        title: 'Release',
        status: 'open',
        issue_type: 'task',
        dependencies: [{ depends_on_id: 'b', type }],
      };
      const exportedIds = new Set(exported ? ['a', 'b'] : ['a']);
      const liveIds = new Set(exported && open ? ['a', 'b'] : ['a']);
      /** @type {string[]} */
      const dropped = [];
      /** @type {string[]} */
      const lostEdges = [];
      const row = projectLive(issue, liveIds, dropped, [], [], { exportedIds, lostEdges });
      assert.equal(lostEdges.length, exported ? 0 : 1);
      assert.equal(dropped.length, exported && !open ? 1 : 0);
      assert.equal(type === 'blocks' ? row.deps?.[0] : row.parent, exported && open ? 'b' : undefined);
    }
  ), propertyParameters());
});

const container = fc.constantFrom(['', ''], ['> ', '> '], ['> > ', '> > '], ['- ', '  '], ['1. ', '   '], ['- > ', '  > '], ['> - ', '>   ']);
const boundary = fc.constantFrom('\n', '\r\n', '\\n');

test('escaped fence boundaries preserve following examples and real criteria', async () => {
  await fc.assert(fc.property(
    fc.constantFrom('~~~', '~~~~', '```', '````'),
    fc.constantFrom('', 'Första 🐞', 'Header\n\nIntro'),
    boundary,
    fc.constantFrom('- literal', '## Acceptance Criteria', 'echo Åland'),
    container,
    (fence, prefix, separator, example, [start, rest]) => {
      const first = [start + fence + 'sh', rest + example, rest + fence];
      const second = '~~~js\nconsole.log("\\n")\n~~~';
      const tail = '## Acceptance Criteria\n- Send `\\n`';
      const escaped = [prefix, first.join('\\n'), second, tail].join(separator);
      const original = [prefix, first.join('\n'), second, tail].join('\n');
      const recovered = splitBody(escaped);
      assert.deepEqual(recovered, splitBody(original));
      assert.deepEqual(recovered.acceptanceCriteria, ['Send `\\n`']);
    }
  ), propertyParameters());
});

test('physical code keeps its literal escapes across mixed container boundaries', async () => {
  await fc.assert(fc.property(
    container, fc.constantFrom('~~~', '~~~~', '```', '````'), boundary, boundary, boundary,
    ([start, rest], fence, before, close, after) => {
      const code = [start + fence + 'js', rest + 'console.log("\\n")', rest + '- literal'].join('\n');
      const end = rest + fence;
      const mixed = 'Intro 🐞' + before + code + close + end + after + '## Acceptance Criteria\\n- Send `\\n`';
      assert.deepEqual(splitBody(mixed), {
        description: ['Intro 🐞', code, end].join('\n'),
        acceptanceCriteria: ['Send `\\n`'],
      });
    }
  ), propertyParameters());
});
