import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { fillDocs, renderDoc } from '../brand/render-docs.js';

const ROOT = new URL('../', import.meta.url);
const BLOB = 'https://tangled.org/voxpelli.com/diarie/blob/main/';
const page = readFileSync(new URL('brand/extensions.html', ROOT), 'utf8');
const front = readFileSync(new URL('brand/index.html', ROOT), 'utf8');

const options = { path: 'lib/extensions/CONTRACT.md', prefix: 'x' };

describe('diarie.dev/extensions.html', () => {
  it('shows the contract, with links that lead somewhere', async () => {
    const html = await fillDocs(page, path => readFile(new URL(path, ROOT), 'utf8'));
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));

    assert.match(html, /<h3 id="contract-facts">/);
    assert.match(html, /<span class="hljs-keyword">export<\/span>/);
    assert.doesNotMatch(html, /<code class="language-/, 'a code block has no colours');
    assert.equal(ids.size, [...html.matchAll(/ id="/g)].length, 'an ID is used twice');

    for (const [, href = ''] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (href.startsWith('#')) assert.ok(ids.has(href.slice(1)), `${href} is not on the page`);
      if (href.startsWith(BLOB)) assert.ok(existsSync(new URL(href.slice(BLOB.length), ROOT)), `${href} is not in the repo`);
    }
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
