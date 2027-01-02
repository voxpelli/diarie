import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checklistLines, contributionLines } from '../lib/source-links.js';

test('checklist lines group by source with optional annotations', () => {
  const root = process.cwd();
  const plain = {
    title: 'Plain',
    checked: false,
    headings: ['Next'],
    source: { file: 'ROADMAP.md', line: 4 },
    links: [],
    issueRefs: [],
  };
  const annotated = {
    ...plain,
    title: 'Review condition',
    checked: true,
    headings: ['Review'],
    source: { file: 'notes.js', line: 9 },
    annotation: 'Note [v2]\n',
  };

  assert.deepEqual(checklistLines(root, [plain, annotated]), [
    'ROADMAP.md — Next',
    '  [ ] Plain — ROADMAP.md:4',
    '',
    'notes.js — Review',
    '  [x] Note [v2] Review condition — notes.js:9',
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
      }, {
        id: 3,
        title: 'Review',
        annotation: 'Note [v2]\nMore',
        term: 'Note',
        condition: 'v2',
        source: { file: 'notes.js', line: 9 },
      }],
    },
  ]), [
    'broken unavailable — unavailable',
    'one',
    'two',
    'Reminders from liggare (2)',
    'review TODO — src.js:7',
    'Note [v2] More Review — notes.js:9',
  ]);
});
