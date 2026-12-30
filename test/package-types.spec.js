import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');

/** @type {{ name: string, exports: Record<string, { types: string, default: string }> }} */
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

/**
 * @param {string} path
 * @returns {ts.ParsedCommandLine}
 */
function config (path) {
  const parsed = ts.getParsedCommandLineOfConfigFile(join(root, path), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: error => assert.fail(String(error.messageText)),
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.errors, []);
  return parsed;
}

test('building declarations cannot shadow source imports on a later check', () => {
  const build = config('declaration.tsconfig.json');
  const sources = build.fileNames.filter(file => file.endsWith('.js'));
  assert.ok(sources.length);
  const outputs = new Set(sources.flatMap(file =>
    ts.getOutputFileNames(build, file, !ts.sys.useCaseSensitiveFileNames).map(name => resolve(name))
  ));
  for (const file of sources) {
    const sibling = resolve(file.replace(/\.js$/, '.d.ts'));
    assert.ok(!outputs.has(sibling), `${sibling} would hide edits to ${file}`);
  }
  for (const entry of Object.values(pkg.exports)) {
    if (entry.types.endsWith('-types.d.ts')) continue;
    assert.ok(outputs.has(resolve(root, entry.types)), `No declarations emitted for ${entry.default}`);
  }
});

test('each workspace checks every Diarie entry against the same source as core', () => {
  for (const file of ['tsconfig.json', ...globSync('packages/*/tsconfig.json', { cwd: root })]) {
    const { options } = config(file);
    const from = resolve(root, file, '../index.js');
    for (const [subpath, entry] of Object.entries(pkg.exports)) {
      const specifier = pkg.name + subpath.slice(1);
      assert.ok(options.paths?.[specifier], `${file} must map ${specifier} even before a build`);
      const source = entry.types.endsWith('-types.d.ts') ? join('lib', basename(entry.types)) : entry.default;
      const result = ts.resolveModuleName(specifier, from, options, ts.sys);
      assert.equal(result.resolvedModule && resolve(result.resolvedModule.resolvedFileName),
        resolve(root, source), `${file} should resolve ${specifier} to its source`);
    }
  }
});
