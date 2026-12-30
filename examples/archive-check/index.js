/** @import { ExtensionPlugin } from 'diarie/extensions' */

/** @satisfies {ExtensionPlugin} */
const archiveCheck = {
  name: 'archive-check',
  description: 'Compare the Linux and Mac results before tagging this release.',
  how () {
    return {
      covers: [
        'Looks for one "Check the archive" box under each of Release / Linux and Release / Mac.',
        'Both must be checked and link to the same build at https://builds.example.org/.',
      ],
      limitations: [{ description: 'Compares the recorded links. Does not fetch the archive or verify a test result.' }],
    };
  },
  lintTasks ({ items }) {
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
      const [check] = checks;
      if (!check || checks.length > 1) {
        errors.push(`Expected one ${platform} archive check. Found ${checks.length}.`);
        continue;
      }

      const { checked, links, source } = check;
      const at = source.line ? `${source.file}:${source.line}` : source.file;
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
    return { errors, warnings: [], notices: [], fileCount: 0 };
  },
};

export default archiveCheck;
