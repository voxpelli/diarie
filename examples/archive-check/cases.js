const build = 'https://builds.example.org/a31e42f';
const check = `Check the [archive](${build})`;

/**
 * Keep both checkboxes and source lines fixed while the evidence changes.
 *
 * @param {string} mac
 * @param {string} note
 * @returns {string}
 */
function release (mac, note) {
  return [
    '# Release', '', '## Linux', '- [x] ' + check, '',
    '## Mac', '- [x] ' + mac, '', note,
  ].join('\n');
}

export const releaseCases = [
  release(check.replace(build, 'https://builds.example.org/'), 'Mac reported a pass. Which build did they use?'),
  release(`~~${check}~~`, 'Mac withdrew the result after finding a stale cache.'),
  release(check, 'Mac retested a31e42f on a clean machine. Passed.'),
  release(check, 'Mac withdrew the result after finding a stale cache.'),
];
