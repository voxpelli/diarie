import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { VALID_ERROR_CODES } from 'diarie/schema';

const read = (/** @type {string} */ path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

describe('public documentation stays aligned with the merged contract', () => {
  it('names every public error code on every public semantic surface', async () => {
    const surfaces = await Promise.all([
      read('README.md'),
      read('brand/index.html'),
      read('brand/brand-book.html'),
      read('brand/tokens.json'),
      read('BRAND.md'),
    ]);

    for (const [index, text] of surfaces.entries()) {
      for (const code of VALID_ERROR_CODES) {
        assert.ok(text.includes(code), `surface ${index} omits ${code}`);
      }
      assert.ok(text.includes('ELIGGARE'), `surface ${index} omits contribution code ELIGGARE`);
      assert.ok(text.includes('EEXTENSION'), `surface ${index} omits contribution code EEXTENSION`);
    }
  });

  it('describes the current Diarium pair and legacy name accurately', async () => {
    const readme = await read('lib/extensions/diarium/README.md');

    assert.match(readme, /`diarium\/`/);
    assert.match(readme, /`\.diarium\/`/);
    assert.doesNotMatch(readme, /reads the existing `\.diarie\/` store/i);
    assert.match(readme, /legacy/);
  });

  it('documents root precedence and the migration exception', async () => {
    const readme = await read('README.md');

    for (const term of [
      '--root',
      'DIARIUM_ROOT',
      'TASKS_ROOT',
      'CLAUDE_PLUGIN_ROOT',
      'empty `--root',
      'Migrate a Beads export safely',
      '--lossy',
      '--force',
      'ELOSSY',
    ]) {
      assert.ok(readme.includes(term), `README omits ${term}`);
    }
  });

  it('keeps active contributor guidance on the merged architecture', async () => {
    const [agents, contributing] = await Promise.all([
      read('AGENTS.md'),
      read('CONTRIBUTING.md'),
    ]);

    assert.match(agents, /lib\/extensions\/diarium\//);
    assert.doesNotMatch(agents, /lib\/store\/|lib\/migrate\/|`TRACKER_DIR`/);
    assert.match(agents, /CLAUDE_PLUGIN_ROOT/);
    assert.match(contributing, /Markdown roadmaps/);
    assert.match(contributing, /extension sources/);
  });

  it('keeps package and design descriptions multi-source and database-honest', async () => {
    const [pkg, design, readme, contributing, product, vision] = await Promise.all([
      read('package.json'),
      read('brand/DESIGN.md'),
      read('README.md'),
      read('CONTRIBUTING.md'),
      read('PRODUCT.md'),
      read('VISION.md'),
    ]);
    const manifest = JSON.parse(pkg);

    assert.match(manifest.description, /Markdown roadmaps/);
    assert.match(manifest.description, /YAML task graphs/);
    assert.match(manifest.description, /Diarie-owned daemon or database/);
    assert.match(design, /Markdown roadmaps/);
    assert.match(design, /read-only extensions/);
    for (const text of [readme, contributing, product, vision]) {
      assert.doesNotMatch(text, /(?:^|\s)no database\b/i);
      assert.match(text, /database/);
    }
  });

  it('documents the project-level and YAML-specific library surfaces', async () => {
    const readme = await read('README.md');

    for (const symbol of [
      'loadProject',
      'computeReady',
      'computeStats',
      'howProject',
      'lintProject',
      'loadTasks',
      'diarie/schema',
    ]) {
      assert.ok(readme.includes(symbol), `README omits ${symbol}`);
    }
  });

  it('keeps vision and extension experiments source-agnostic and explicit about scope', async () => {
    const [vision, experiments, contract] = await Promise.all([
      read('VISION.md'),
      read('lib/extensions/EXPERIMENTS.md'),
      read('lib/extensions/CONTRACT.md'),
    ]);

    assert.match(vision, /Sources add evidence, not invented truth/);
    assert.match(vision, /init` and `migrate` are explicit, bounded bootstrap exceptions/);
    assert.match(vision, /routine CLI use reading them/);
    assert.match(experiments, /# Extension contract experiments/);
    assert.match(experiments, /normative protocol.*CONTRACT\.md/);
    assert.match(experiments, /outside protocol 1/);
    assert.match(contract, /External source packages implement `SourcePlugin`/);
    assert.match(contract, /never become graph nodes by themselves/);
    assert.match(contract, /partial[^.]*require a reason/);
  });

  it('points current guidance at AGENTS.md, not the removed CLAUDE.md', async () => {
    const activeDocs = await Promise.all([
      read('README.md'),
      read('AGENTS.md'),
      read('CONTRIBUTING.md'),
      read('lib/schema.js'),
      read('brand/DESIGN.md'),
      read('lib/commands/init.js'),
    ]);

    for (const [index, text] of activeDocs.entries()) {
      assert.doesNotMatch(text, /CLAUDE\.md/, `active surface ${index} still references CLAUDE.md`);
      assert.doesNotMatch(text, /lib\/store\/|lib\/migrate\//,
        `active surface ${index} still references a removed core module`);
    }
  });
});
