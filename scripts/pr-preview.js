import { compare } from './pr-preview/compare.js';
import { render } from './pr-preview/render.js';

const [before, after, base, head] = process.argv.slice(2);
if (!before || !after || !base || !head) {
  throw new Error('Usage: node scripts/pr-preview.js BASE_DIR HEAD_DIR MERGE_BASE_SHA HEAD_SHA');
}
const report = await compare(before, after);
process.stdout.write(render(report, { repo: process.env['GITHUB_REPOSITORY'] ?? '', base, head }));
