import { archiveErrors } from '../examples/archive-check/index.js';
import { parseRoadmap } from '../lib/extensions/roadmap/parse.js';

/** @typedef {{line:number, title:string, label:string, kind:string, section?:string}} Row */

const descriptions = new Map([
  ['list items without checkboxes', 'Plain list'],
  ['prose outside checklist items', 'Prose'],
  ['additional prose in checkbox items', 'Continuation'],
  ['code blocks', 'Code'],
  ['tables', 'Table'],
  ['YAML front matter', 'Front matter'],
]);

/**
 * Format one file locally. Only the CLI has a project, settings and linked files.
 *
 * @param {string} source
 * @param {boolean} [release] Apply the example project's archive rule.
 * @returns {{tasks:Row[], outside:Row[], counts:string, errors?:string[]}}
 */
export function readExample (source, release = false) {
  const { gaps, items, markedItems } = parseRoadmap('ROADMAP.md', source, true);
  const lines = source.split(/\r\n?|\n/);
  const tasks = items.map(({ annotation, at, checked, hasStrikethrough, headings, title }) => ({
    line: at.start,
    title: [annotation, hasStrikethrough && '[strikethrough]', title].filter(Boolean).join(' ') || '(untitled)',
    section: headings.join(' / '),
    label: checked ? 'Checked' : 'Open',
    kind: checked ? 'checked' : 'open',
  }));
  const marks = new Map(markedItems.map(item => [item.line, item]));
  /** @type {Row[]} */
  const outside = [];
  for (const { description, line } of gaps) {
    const mark = marks.get(line);
    if (mark) {
      // The marker precedes any inline HTML gaps on the same line.
      marks.delete(line);
      outside.push({ line, title: mark.title, label: mark.marker + ' ' + mark.label, kind: 'marked' });
      continue;
    }
    const label = descriptions.get(description);
    const raw = lines[line - 1]?.trim() ?? '';
    const title = label === 'Plain list' ? raw.replace(/^(?:[-*+]|\d+[.)])\s+/, '') : raw;
    outside.push({ line, title: label ? title : description, label: label ?? 'Context', kind: 'context' });
  }
  const checked = tasks.filter(task => task.kind === 'checked').length;
  const errors = release && archiveErrors(items.map(({ at, ...item }) => ({
    ...item, source: { file: at.file, line: at.start },
  })));
  return { tasks, outside, ...(errors && { errors }), counts: `${tasks.length - checked} open · ${checked} checked` };
}
