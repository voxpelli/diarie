import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { it } from 'node:test';
import {
  dirname, join, relative, resolve, sep,
} from 'node:path';

import { parseRoadmap } from '../lib/extensions/roadmap/parse.js';

// npm always includes the root README. A link that works in a checkout can
// point outside the files allowlist, particularly across workspace packages.
for (const name of ['.', 'packages/diarie-liggare']) {
  it(`keeps relative documentation links inside the package at ${name}`, () => {
    const root = resolve(import.meta.dirname, '..', name);
    /** @type {{ files: string[] }} */
    const { files } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const included = new Set(globSync(['README.md', ...files], { cwd: root }));
    const missing = [];
    for (const file of included) {
      if (!file.endsWith('.md')) continue;
      const markdown = readFileSync(join(root, file), 'utf8');
      for (const { line, url } of parseRoadmap(file, markdown).links) {
        const [path] = url.split('#');
        if (!path || /^[a-z]+:/i.test(path)) continue;
        const target = relative(root, resolve(root, dirname(file), path));
        if (!included.has(target)) missing.push(`${file.split(sep).join('/')}:${line} → ${url}`);
      }
    }
    assert.deepEqual(missing, []);
  });
}
