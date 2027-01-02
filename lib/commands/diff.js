import { peowly } from 'peowly';

import { compare } from '../diff/compare.js';
import { comparisonData } from '../diff/report.js';
import { outputFlags } from '../flags/index.js';
import { jsonOut, textOut } from '../format.js';
import { InputError } from '../utils/errors.js';

/** @import { AnyFlags, TypedFlags } from 'peowly' */
/** @import { CliCommand } from 'peowly-commands' */

const usage = '<base-directory> [head-directory] [--summary | --details | --markdown | --html | --json]';
const flags = /** @satisfies {AnyFlags} */ ({
  ...outputFlags,
  summary: { type: 'boolean', description: 'Print only group counts and outcomes' },
  details: { type: 'boolean', description: 'Show all changed fields and source locations in the terminal' },
  markdown: { type: 'boolean', description: 'Write a Markdown report with headings and lists' },
  html: { type: 'boolean', description: 'Write a self-contained HTML report' },
});

/**
 * @param {string[]} input
 * @param {TypedFlags<typeof flags>} options
 * @returns {{base:string, head:string}}
 */
function selection (input, options) {
  const [base, head = '.'] = input;
  if (!base || !head || input.length > 2 || Object.values(options).filter(Boolean).length > 1) {
    throw new InputError('diff takes one or two directories and at most one output option', `Usage: diarie diff ${usage}`, 'EUSAGE');
  }
  return { base, head };
}

/** @type {CliCommand} */
export const diff = {
  description: 'Compare built-in plans in two directories (head defaults to the current directory)',
  async run (args, meta, { parentName }) {
    const { flags: options, input } = peowly({
      ...meta,
      args,
      name: `${parentName} diff`,
      description: diff.description,
      options: flags,
      usage,
    });
    const { base, head } = selection(input, options);
    const report = await compare(base, head);
    if (report.problems.length) process.exitCode = 1;
    if (options.json) {
      jsonOut(comparisonData(report, { base, head }));
    } else if (options.html) {
      const { render } = await import('../diff/html.js');
      textOut(render(report, { repo: '', base: '', head: '', directories: [base, head] }));
    } else {
      const { renderText } = await import('../diff/text.js');
      textOut(renderText(report, {
        markdown: options.markdown,
        summary: options.summary,
        details: options.details,
        directories: [base, head],
      }));
    }
  },
};
