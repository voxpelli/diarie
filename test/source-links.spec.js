import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checklistLines, contributionLines } from '../lib/source-links.js';

test('checklist lines group by source and format reminder conditions', () => {
  const root = process.cwd();
  const plain = {
    title: 'Plain',
    checked: false,
    headings: ['Next'],
    source: { file: 'ROADMAP.md', line: 4 },
    links: [],
    issueRefs: [],
  };
  const reminder = {
    ...plain,
    title: 'Review condition',
    checked: true,
    headings: ['Due in Liggare'],
    source: { file: 'notes.js', line: 9 },
    reminder: {
      id: 1,
      title: 'Review condition',
      term: 'review',
      condition: 'diarie',
      source: { file: 'notes.js', line: 9 },
    },
  };

  assert.deepEqual(checklistLines(root, [plain, reminder]), [
    'ROADMAP.md — Next',
    '  [ ] Plain — ROADMAP.md:4',
    '',
    'Due in Liggare',
    '  [x] review Review condition [diarie] — notes.js:9',
  ]);
});

test('contribution lines cover errors, messages and reminders', () => {
  assert.deepEqual(contributionLines('/tmp', [
    { name: 'broken', code: 'EFAIL', error: 'unavailable' },
    { name: 'notice', messages: ['one', 'two'] },
    {
      name: 'liggare',
      reminders: [{
        id: 2,
        title: 'TODO',
        term: 'review',
        condition: '',
        source: { file: 'src.js', line: 7 },
      }],
    },
  ]), [
    'broken unavailable — unavailable',
    'one',
    'two',
    'Reminders from liggare (1)',
    'review TODO — src.js:7',
  ]);
});
