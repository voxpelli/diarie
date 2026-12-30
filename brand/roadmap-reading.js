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
 * @returns {{tasks:Row[], outside:Row[], counts:string}}
 */
export function readExample (source) {
  const { gaps, items, markedItems } = parseRoadmap('ROADMAP.md', source, true);
  const lines = source.split(/\r\n?|\n/);
  const tasks = items.map(({ annotation, at, checked, headings, title }) => ({
    line: at.start,
    title: [annotation, title].filter(Boolean).join(' ') || '(untitled)',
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
  return { tasks, outside, counts: `${tasks.length - checked} open · ${checked} checked` };
}
