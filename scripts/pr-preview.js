import { writeFileSync } from 'node:fs';

import { compare } from '../lib/diff/compare.js';
import { render } from '../lib/diff/html.js';
import { comparisonData } from '../lib/diff/report.js';
import { renderText } from '../lib/diff/text.js';

const [before, after, base, head, markdownFile, jsonFile] = process.argv.slice(2);
if (!before || !after || !base || !head) {
  throw new Error('Usage: node scripts/pr-preview.js BASE_DIR HEAD_DIR MERGE_BASE_SHA HEAD_SHA [MARKDOWN_FILE] [JSON_FILE]');
}
const report = await compare(before, after);
const refs = { repo: process.env['GITHUB_REPOSITORY'] ?? '', base, head };
process.stdout.write(render(report, refs));
if (markdownFile) writeFileSync(markdownFile, renderText(report, { markdown: true, refs }));
if (jsonFile) writeFileSync(jsonFile, JSON.stringify(comparisonData(report, refs), undefined, 2) + '\n');
