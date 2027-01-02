import { releaseCases } from '../examples/archive-check/cases.js';
import { readExample } from './roadmap-reading.js';

/** @import { Row } from './roadmap-reading.js' */

/**
 * @param {string} id
 * @returns {HTMLElement}
 */
function element (id) {
  const node = document.querySelector('#' + id);
  if (!(node instanceof globalThis.HTMLElement)) throw new Error('Missing reader element ' + id);
  return node;
}

const input = element('plan');
if (!(input instanceof globalThis.HTMLTextAreaElement)) throw new TypeError('Expected Markdown textarea');
const plan = input;
const counts = element('counts');
const results = element('results');
const numbers = element('numbers');
const clear = element('clear');
const restore = element('restore');
const example = element('example');
if (!(example instanceof globalThis.HTMLSelectElement)) throw new TypeError('Expected example selector');
const originals = [plan.defaultValue, ...releaseCases];
const drafts = [...originals];
let selected = 0;
for (const [i] of releaseCases.entries()) {
  const option = document.createElement('option');
  option.textContent = 'Release ' + (i + 1);
  example.append(option);
}
example.selectedIndex = selected;
element('examples').hidden = false;

/** @param {number} line */
function selectLine (line) {
  const lines = plan.value.split('\n');
  const start = lines.slice(0, line - 1).reduce((offset, text) => offset + text.length + 1, 0);
  plan.focus();
  plan.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  const height = Number.parseFloat(globalThis.getComputedStyle(plan).lineHeight);
  plan.scrollTop = Math.max(0, (line - 2) * height);
  plan.scrollLeft = 0;
}

/**
 * @param {string} text
 * @returns {HTMLParagraphElement}
 */
function message (text) {
  const p = document.createElement('p');
  p.textContent = text;
  results.append(p);
  return p;
}

/** @param {string} reason */
function readerError (reason) {
  const command = document.createElement('code');
  command.textContent = 'diarie how';
  message(reason).append(' The ', command, ' command checks local files.');
}

/** @param {Row[]} rows */
function show (rows) {
  for (const { kind, label, line, section, title } of rows.slice(0, 100)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'entry ' + kind;
    const number = document.createElement('span');
    number.textContent = String(line);
    number.setAttribute('aria-label', 'Select line ' + line);
    const name = document.createElement('span');
    name.textContent = title;
    if (section) {
      const small = document.createElement('small');
      small.textContent = section;
      name.append(small);
    }
    const state = document.createElement('span');
    state.textContent = label;
    button.append(number, name, state);
    button.addEventListener('click', () => selectLine(line));
    results.append(button);
  }
  if (rows.length > 100) message(`Showing 100 of ${rows.length} entries in this group.`);
}

function update () {
  const source = plan.value;
  clear.hidden = source.length === 0;
  restore.hidden = source === originals[selected];
  results.replaceChildren();
  results.scrollTop = 0;
  numbers.textContent = '';
  if (source.length > 60000) {
    counts.textContent = 'File too large';
    readerError('The browser reads up to 60,000 characters.');
    return;
  }
  const lines = source.split('\n');
  numbers.textContent = lines.map((_, i) => i + 1).join('\n');
  numbers.style.width = lines.length >= 1000 ? '5.5ch' : '';
  plan.style.marginLeft = lines.length >= 1000 ? '6.5ch' : '';
  numbers.scrollTop = plan.scrollTop;
  try {
    const { counts: summary, errors, outside, tasks } = readExample(source, selected > 0);
    counts.textContent = summary;
    show(tasks);
    if (errors) {
      message(errors.length ? errors.join(' ') : 'The two checked build links match.');
      message('The archive rule checks recorded links only. Read the notes before tagging.');
    }
    if (!tasks.length) message(source.trim() ? 'No list checkboxes found.' : 'The editor is empty.');
    if (outside.length) {
      message('Outside the count');
      show(outside);
    }
  } catch {
    results.replaceChildren();
    counts.textContent = 'Unable to read';
    readerError('The browser couldn’t read this Markdown.');
  }
}

// The initial example stays readable even when the script cannot load.
plan.readOnly = false;
element('intro').textContent = 'Diarie updates the checklist as you type or paste Markdown. Selecting a result highlights the original line.';
example.addEventListener('change', () => {
  drafts[selected] = plan.value;
  selected = example.selectedIndex;
  plan.value = drafts[selected] ?? '';
  update();
});
plan.addEventListener('scroll', () => { numbers.scrollTop = plan.scrollTop; });
plan.addEventListener('input', update);
clear.addEventListener('click', () => {
  plan.value = '';
  update();
  plan.focus();
});
restore.addEventListener('click', () => {
  plan.value = originals[selected] ?? '';
  update();
  plan.focus();
});
update();
