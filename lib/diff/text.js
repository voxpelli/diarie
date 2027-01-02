import { isUnknownArray } from '@voxpelli/typed-utils';
import { getOutputStyler } from 'markdown-or-chalk';

import { plainText } from '../utils/plain-text.js';
import {
  explain, fieldsFor, label, stateLabel, summarize, total,
} from './report.js';

/** @import { Change, Entry, Report } from './compare.js' */
/** @import { Revisions } from './report.js' */
/** @typedef {{ markdown?:boolean|undefined, details?:boolean|undefined, summary?:boolean|undefined, directories?:[string,string], refs?:Revisions }} Options */

/**
 * Raw HTML is limited to the disclosure controls in GitHub Markdown.
 * Keep repository input inside the summary's text node.
 *
 * @param {string} value
 * @returns {string}
 */
function escape (value) {
  return plainText(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * @param {Entry['at']} at
 * @returns {string}
 */
function location ({ file, line }) {
  return plainText(file) + (line ? `:${line}` : '');
}

/**
 * Render one reading in the terminal or as portable Markdown. A pipe
 * never needs a terminal emulator to recover a status or a file name.
 *
 * @param {Report} report
 * @param {Options} options
 * @returns {string}
 */
export function renderText (report, { details, directories, markdown, refs, summary }) {
  const format = getOutputStyler(markdown ? 'markdown' : (process.stdout.isTTY && !process.env['NO_COLOR'] ? 'ansi' : 'text'));
  const { byFile, compact, entries, grouped, index, parts, paths, title } = summarize(report);
  const expanded = markdown || details || (!summary && entries === 1);

  /**
   * @param {string} value
   * @returns {string}
   */
  const code = value => format.code(plainText(value));
  /**
   * @param {string} value
   * @returns {string}
   */
  const prose = value => markdown
    ? format.fromMdast({ type: 'text', value: plainText(value) }).trimEnd()
    : plainText(value);

  /**
   * @param {Entry['at']} at
   * @param {boolean} after
   * @returns {string}
   */
  function source (at, after) {
    const place = code(location(at));
    if (!refs?.repo || !markdown) return place;
    const sha = after ? refs.head : refs.base;
    const path = at.file.split('/').map(segment => encodeURIComponent(segment)).join('/');
    return format.hyperlink(place, `https://github.com/${refs.repo}/blob/${sha}/${path}${at.line ? `#L${at.line}` : ''}`);
  }

  /**
   * @param {unknown} value
   * @returns {string}
   */
  function show (value) {
    if (value === undefined || (isUnknownArray(value) && !value.length)) return 'None';
    if (!isUnknownArray(value)) return prose(String(value));
    const items = value.map(item => prose(String(item)));
    return items.length > 1 ? '\n' + format.list(items).trimEnd() : items[0] ?? 'None';
  }

  /**
   * @param {Change} change
   * @param {boolean} task
   * @returns {string}
   */
  function record (change, task) {
    const { after, before } = change;
    const item = after ?? before;
    if (!item) return '';
    const original = after ? before : undefined;
    const related = task ? index.get(item.context) : undefined;
    const id = task ? item.context : location(item.at);
    const state = stateLabel(change);
    /** @type {string[]} */
    const lines = [];
    if (related?.reason) {
      lines.push(`${format.bold(related.reason.title)} — ${explain(related.reason, code).join(' ')}`);
    }
    if (related?.unblocked.size) {
      lines.push(`${format.bold('Helped unblock')} ${[...related.unblocked].map(id => code(id)).join(', ')}`);
    }
    if (!after && !item.unlinked) {
      lines.push(task
        ? 'The ID is absent at the head. Removal does not establish completion.'
        : 'The item may have moved or been rewritten. Removal does not establish completion.');
    }
    if (original && original.title !== item.title) lines.push(`Previous title · ${prose(original.title)}`);
    if (!task && item.context) lines.push(prose(item.context));
    const keys = fieldsFor(item, original, related);
    if (expanded) {
      if (item.headings?.length) lines.push(item.headings.map(value => prose(value)).join(' / '));
      if (before?.at.file) lines.push(`Before · ${source(before.at, false)}`);
      if (after?.at.file) lines.push(`After · ${source(after.at, true)}`);
      if (related && original && item.fields['status'] === original.fields['status'] && item.fields['status'] !== item.state) {
        lines.push(`Recorded status · ${show(item.fields['status'])}`);
      }
      for (const key of keys) {
        const name = format.bold(prose(label(key)));
        const left = original?.fields[key];
        const right = item.fields[key];
        if (key === 'description' && typeof left === 'string' && left && typeof right === 'string' && right.startsWith(left)) {
          lines.push(`${name} · Appended · ${prose(right.slice(left.length).trimStart())}`);
          continue;
        }
        const current = show(right);
        const previous = original && show(left);
        if (previous !== undefined && (previous.length + current.length > 72 || previous.includes('\n') || current.includes('\n'))) {
          const pair = [`Before${previous.startsWith('\n') ? '' : ' · '}${previous}`, `After${current.startsWith('\n') ? '' : ' · '}${current}`];
          lines.push(`${name}\n${format.list(pair).trimEnd()}`);
        } else if (current.startsWith('\n')) {
          lines.push(name + current);
        } else {
          lines.push(`${name} · ${previous === undefined ? '' : `${previous} → `}${current}`);
        }
      }
    } else if (original && keys.length) {
      lines.push(`Changed · ${keys.map(key => plainText(label(key))).join(', ')}`);
    }
    if (markdown) {
      const heading = `<strong>${escape(item.title)}</strong> · ${escape(state)} · <code>${escape(id)}</code>`;
      const body = lines.length ? format.list(lines).trimEnd() : '';
      return entries === 1 && !item.unlinked
        ? `${format.header(prose(item.title), 2).trim()}\n\n${prose(state)} · ${code(id)}\n\n${body}`
        : `<details><summary>${heading}</summary>\n\n${body}\n\n</details>`;
    }
    return format.list([[`${format.bold(plainText(item.title))} · ${plainText(state)} · ${code(id)}`, ...lines].join('\n')]).trimEnd();
  }

  const blocks = [format.header(title).trim()];
  if (directories) blocks.push(`Base ${code(directories[0])} → Head ${code(directories[1])}`);
  if (refs) blocks.push(`Merge base ${code(refs.base.slice(0, 9))} → Head ${code(refs.head.slice(0, 9))}`);
  if (report.problems.length) {
    blocks.push('Changes are withheld. Check the linked paths and run `diarie validate` on the affected revision.',
      format.list(report.problems.map(problem => prose(problem))).trimEnd());
  } else {
    for (const part of parts) {
      const file = byFile && part.symbol === 'file';
      const note = part.note ? ` · ${part.note}` : '';
      const fold = markdown && grouped && compact;
      if (fold) blocks.push(`<details><summary><strong>${escape(part.title)}</strong>${note}</summary>`);
      else if (grouped) blocks.push(format.header((file ? code(part.title) : part.title) + note, 2).trim());
      else if (part.note && part.items.length !== 1) blocks.push(part.note);
      if (!summary) {
        if (part.items.length) blocks.push(part.items.map(item => record(item, part.symbol !== 'file')).join(markdown || expanded ? '\n\n' : '\n'));
        if (part.symbol === 'link') {
          for (const changes of paths.values()) {
            const added = Boolean(changes[0]?.after);
            const item = changes[0]?.after ?? changes[0]?.before;
            if (!item?.unlinked) continue;
            blocks.push(`${format.bold(added ? 'Newly linked' : 'No longer linked')} · ${code(item.at.file)} · ${source(item.unlinked, added)}`,
              `${total(changes.length, 'item')} ${added ? 'entered' : 'left'} the comparison.${added ? '' : ' This does not establish deletion or completion.'}`);
            if (expanded) blocks.push(changes.map(item => record(item, false)).join('\n\n'));
          }
        }
      }
      if (fold) blocks.push('</details>');
    }
    if (compact && !expanded && !summary) blocks.push('Use --details for field changes and sources.');
  }
  blocks.push('Built-in Diarium and linked roadmaps only. Project extensions are off.');
  return blocks.join('\n\n') + '\n';
}
