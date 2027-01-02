/** @import { ContributorContext, ExtensionPlugin } from 'diarie/extensions' */

/**
 * @param {{file:string,line?:number}} source
 * @returns {string}
 */
function location ({ file, line }) {
  return line ? `${file}:${line}` : file;
}

/**
 * Shared with the one-file browser exercise.
 *
 * @param {ContributorContext['items']} items
 * @returns {string[]}
 */
export function archiveErrors (items) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const results = [];
  /** @type {Set<string>} */
  const builds = new Set();
  for (const platform of ['Linux', 'Mac']) {
    const checks = items.filter(({ headings, title }) =>
      headings.length === 2 && headings[0] === 'Release' && headings[1] === platform && title === 'Check the archive'
    );
    const plain = checks.filter(item => !item.annotation);
    const direct = plain.filter(item => !item.hasStrikethrough);
    if (!direct.length && plain.length) {
      const places = plain.map(item => location(item.source)).join(', ');
      errors.push(`${places}: ${platform} check contains strikethrough. Record a current result separately after a retest.`);
      continue;
    }
    const [check] = direct;
    if (!check || direct.length > 1) {
      const places = (check ? direct : checks).map(item => location(item.source));
      const where = places.length ? places.join(', ') + ': ' : '';
      errors.push(`${where}Record one ${platform} check directly in a plain checkbox. Found ${direct.length}.`);
      continue;
    }

    const { checked, links, source } = check;
    const at = location(source);
    const [url] = links;
    if (!checked) errors.push(`${at}: ${platform} check is open.`);
    else if (!url || links.length > 1 || !/^https:\/\/builds\.example\.org\/[a-f\d]{7,40}$/.test(url)) {
      errors.push(`${at}: link the ${platform} result to one build.`);
    } else {
      results.push(`${platform} ${url} at ${at}`);
      builds.add(url);
    }
  }
  if (builds.size > 1) errors.push(`Different archives: ${results.join(', ')}.`);
  return errors;
}

/** @satisfies {ExtensionPlugin} */
const archiveCheck = {
  name: 'archive-check',
  description: 'Compare the Linux and Mac results before tagging this release.',
  how () {
    return {
      covers: [
        'Looks for one "Check the archive" box under each of Release / Linux and Release / Mac.',
        'Use plain checkboxes without strikethrough, outside quotations and footnotes. Both must be checked and link to the same build at https://builds.example.org/.',
      ],
      limitations: [{ description: 'Compares the recorded links. Does not fetch the archive or verify a test result.' }],
    };
  },
  lintTasks ({ items }) {
    return { errors: archiveErrors(items), warnings: [], notices: [], fileCount: 0 };
  },
};

export default archiveCheck;
