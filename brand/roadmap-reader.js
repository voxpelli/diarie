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

/** @param {string} text */
function message (text) {
  const p = document.createElement('p');
  p.textContent = text;
  results.append(p);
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
  restore.hidden = source === plan.defaultValue;
  results.replaceChildren();
  results.scrollTop = 0;
  numbers.textContent = '';
  if (source.length > 60000) {
    counts.textContent = 'File too large';
    message('Try an excerpt under 60,000 characters, or run diarie how locally to inspect the full file.');
    return;
  }
  const lines = source.split('\n');
  numbers.textContent = lines.map((_, i) => i + 1).join('\n');
  numbers.style.width = lines.length >= 1000 ? '5.5ch' : '';
  plan.style.marginLeft = lines.length >= 1000 ? '6.5ch' : '';
  numbers.scrollTop = plan.scrollTop;
  try {
    const { counts: summary, outside, tasks } = readExample(source);
    counts.textContent = summary;
    show(tasks);
    if (!tasks.length) message(source.trim() ? 'No list checkboxes found.' : 'Paste a plan or try the example.');
    if (outside.length) {
      message('Outside the count');
      show(outside);
    }
  } catch {
    results.replaceChildren();
    counts.textContent = 'Unable to read';
    message('Try a shorter excerpt or check the file with diarie how.');
  }
}

// The initial example stays readable even when the script cannot load.
plan.readOnly = false;
element('intro').textContent = 'Paste a Markdown plan to see which lines Diarie counts. Select a result to find the original line.';
plan.addEventListener('scroll', () => { numbers.scrollTop = plan.scrollTop; });
plan.addEventListener('input', update);
clear.addEventListener('click', () => {
  plan.value = '';
  update();
  plan.focus();
});
restore.addEventListener('click', () => {
  plan.value = plan.defaultValue;
  update();
  plan.focus();
});
update();
