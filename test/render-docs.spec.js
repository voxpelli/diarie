import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { DOC_PAGES, MARKDOWN_PAGES } from '../brand/doc-pages.js';
import { fillDocs, renderDoc } from '../brand/render-docs.js';

const ROOT = new URL('../', import.meta.url);
const BLOB = 'https://tangled.org/voxpelli.com/diarie/blob/main/';
const page = readFileSync(new URL('brand/extensions.html', ROOT), 'utf8');
const front = readFileSync(new URL('brand/index.html', ROOT), 'utf8');

const options = { path: 'lib/extensions/CONTRACT.md', prefix: 'x' };

it('renders each documentation page, with links between sections that exist', async () => {
  const pages = new Map([['index.html', front]]);
  for (const name of DOC_PAGES) {
    const source = await readFile(new URL(`brand/${name}`, ROOT), 'utf8');
    const html = MARKDOWN_PAGES.includes(name)
      ? await fillDocs(source, path => readFile(new URL(path, ROOT), 'utf8'))
      : source;
    assert.ok(front.includes(`href="${name}"`), `missing link to ${name} on the home page`);
    assert.ok(html.includes(`href="${name}" aria-current="page"`));
    pages.set(name, html);
  }

  for (const [name, html] of pages) {
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length, `an ID is used twice on ${name}`);
    for (const [, href = ''] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (href.startsWith(BLOB)) assert.ok(existsSync(new URL(href.slice(BLOB.length), ROOT)), `${href} is not in the repo`);
      const local = /^([\w-]+\.html)?#(.+)$/.exec(href);
      if (local) assert.ok(pages.get(local[1] ?? name)?.includes(` id="${local[2]}"`), `${name} links to missing ${href}`);
    }
  }
});

describe('diarie.dev/extensions.html', () => {
  it('shows the highlighted contract', async () => {
    const html = await fillDocs(page, path => readFile(new URL(path, ROOT), 'utf8'));
    assert.match(html, /<h3 id="contract-facts">/);
    assert.match(html, /<span class="hljs-keyword">export<\/span>/);
    assert.doesNotMatch(html, /<code class="language-/, 'a code block has no colours');
  });

  it('names every extension package, here and on the front page', () => {
    for (const name of readdirSync(new URL('packages/', ROOT))) {
      assert.ok(page.includes(`>${name}</a></dt>`), `${name} is not in extensions.html`);
      assert.ok(front.includes(`<code>${name.replace('diarie-', '')}</code>`), `${name} is not in index.html`);
    }
  });
});

describe('renderDoc()', () => {
  it('takes one section, and not the next', () => {
    const html = renderDoc('# T\n\n## A\n\none\n\n### Sub\n\n## B\n\ntwo\n', { ...options, section: 'A' });
    assert.equal(html, '<p>one</p>\n<h4 id="x-sub">Sub</h4>');
  });

  it('refuses a section that is not there', () => {
    assert.throws(() => renderDoc('# T\n', { ...options, section: 'Gone' }), /no heading Gone/);
  });

  it('refuses a link that leaves the repository', () => {
    assert.throws(() => renderDoc('# T\n\n[a](../../../../../../x)\n', options), /outside the repository/);
  });

  it('refuses a page with nowhere to put the docs', async () => {
    await assert.rejects(fillDocs('<p></p>', async () => ''), /nowhere/);
  });
});
