/**
 * Loading extension packages by name, from real `node_modules` directories.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  mkdirSync, mkdtempSync, rmSync, writeFileSync,
} from 'node:fs';

import { extensionPackage } from '../../lib/extensions-packages.js';

/** @import { TestContext } from 'node:test' */

const cli = fileURLToPath(new URL('../../cli.js', import.meta.url));

/**
 * @param {TestContext} t
 * @returns {string}
 */
function project (t) {
  const root = mkdtempSync(join(tmpdir(), 'diarie-packages-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  return root;
}

/**
 * @param {string} dir The directory that holds `node_modules`.
 * @param {string} packageName
 * @param {{name?:string,body?:string,exports?:unknown}} [options]
 * @returns {void}
 */
function install (dir, packageName, { body, exports = './index.js', name = packageName.replace(/^diarie-/, '') } = {}) {
  const target = join(dir, 'node_modules', packageName);
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: packageName, version: '1.0.0', type: 'module', exports }));
  writeFileSync(join(target, 'index.js'), body ??
    `export default { name: ${JSON.stringify(name)}, async contribute () { return { messages: ['from ${packageName}'] }; } };`);
}

/**
 * @param {string} root
 * @param {string[]} args
 * @returns {{status:number|null,code?:string,error?:string,messages:string[]}}
 */
function ready (root, ...args) {
  const { status, stdout } = spawnSync(process.execPath, [cli, 'ready', '--json', '--root', root, ...args], { encoding: 'utf8' });
  const { code, contributions = [], error } = JSON.parse(stdout);
  return { status, code, error, messages: contributions.flatMap((/** @type {{messages?:string[]}} */ entry) => entry.messages ?? []) };
}

test('a name stands for one package, and never for a path', () => {
  assert.equal(extensionPackage('foo'), 'diarie-foo');
  assert.equal(extensionPackage('diarie-foo'), 'diarie-foo');
  assert.equal(extensionPackage('@me'), '@me/diarie');
  for (const name of ['@me/diarie', '@me/diarie-foo', '@me/foo']) assert.equal(extensionPackage(name), name, 'a full name is itself');
  for (const name of [
    '', '.', '..', './foo', '../foo', '/foo', 'foo/bar', 'diarie-../../evil', 'diarie-x/../evil', String.raw`diarie-x\..\evil`,
    '@me/', '@me/..', '@me/../evil', '@me/.foo', '@me/diarie/foo', '@me/diarie-../evil', '@../diarie-foo', 'FOO', ' foo', 'foo ', 'foo\n', 'file:///foo', 'node:fs', 'foo?x', '%2e%2e',
  ]) assert.equal(extensionPackage(name), undefined, JSON.stringify(name));
});

test('the CLI loads an extension that Diarie has never heard of', t => {
  const root = project(t);
  install(root, 'diarie-foo');
  install(root, '@acme/diarie', { name: '@acme' });
  assert.deepEqual(ready(root, '--extension', 'foo').messages, ['from diarie-foo']);
  for (const name of ['@acme', '@acme/diarie']) assert.deepEqual(ready(root, '--extension', name).messages, ['from @acme/diarie'], name);
  install(root, '@acme/other');
  assert.deepEqual(ready(root, '--extension', '@acme/other').messages, ['from @acme/other']);
});

test('two names for one extension are a repeat within a list, and one extension across lists', t => {
  const root = project(t);
  for (const flag of ['--extension', '--only']) {
    for (const names of [['@me', '@me/diarie'], ['liggare', 'diarie-liggare'], ['foo', 'diarie-foo']]) {
      const { code, error } = ready(root, ...names.flatMap(name => [flag, name]));
      assert.deepEqual([code, error], ['EUSAGE', `Repeated extension "${names[1]}"`], names.join(','));
    }
    assert.doesNotMatch(ready(root, flag, '@me', flag, '@me/foo').error ?? '', /Repeated/);
  }
  install(root, 'diarie-foo');
  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["foo","diarie-foo"]}');
  assert.equal(ready(root).code, 'ECONFIG');
  writeFileSync(join(root, 'diarie.config.json'), '{"extensions":["foo"]}');
  assert.deepEqual(ready(root, '--extension', 'diarie-foo').messages, ['from diarie-foo']);
});

/**
 * @param {string} name
 * @param {string} state
 * @returns {string} An extension that reads nothing, and says how complete that is.
 */
const stating = (name, state) => `export default { name: '${name}', async readSnapshot ({ root }) { return {
    protocol: 1, provider: '${name}', scope: root, facts: [], diagnostics: [],
    coverage: [{ scope: root, claim: 'all', ${state} }],
  }; } };`;

test('a package can state tasks', t => {
  const root = project(t);
  install(root, 'diarie-foo', { body: stating('foo', "state: 'unknown', reason: 'a fixture'") });
  install(root, '@acme/diarie', { body: stating('@acme', "state: 'complete'") });
  assert.equal(ready(root, '--only', 'diarie-foo', '--strict').status, 2);
  assert.equal(ready(root, '--extension', 'foo', '--strict').status, 2, 'the same package');
  for (const name of ['@acme', '@acme/diarie']) assert.equal(ready(root, '--only', name, '--strict').status, 0, name);
  for (const flag of ['--extension', '--only']) {
    assert.match(ready(root, flag, '@gone').error ?? '', /npm install --save-dev @gone\/diarie$/);
    const missing = ready(root, flag, 'diarie-gone');
    assert.equal(missing.code, 'ECONFIG');
    assert.match(missing.error ?? '', /npm install --save-dev diarie-gone$/);
  }
});

test('a monorepo package finds what is installed at the repository root', t => {
  const root = project(t);
  const nested = join(root, 'packages', 'sub');
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(nested, 'ROADMAP.md'), '- [ ] Check this\n');
  install(root, 'diarie-foo');
  // Outside a repository, a directory above the project may belong to someone else.
  assert.equal(ready(nested, '--extension', 'foo').code, 'ECONFIG');
  mkdirSync(join(root, '.git'));
  assert.equal(ready(nested, '--extension', 'foo').code, 'ECONFIG', 'an empty marker does not establish a shared checkout');
  writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  assert.deepEqual(ready(nested, '--extension', 'foo').messages, ['from diarie-foo']);
});

test('a worktree shares its installed packages with the projects in it', t => {
  const root = project(t);
  const nested = join(root, 'sub');
  mkdirSync(nested);
  writeFileSync(join(nested, 'ROADMAP.md'), '- [ ] Check this\n');
  writeFileSync(join(root, '.git'), 'gitdir: ../repo/.git/worktrees/example\n');
  install(root, 'diarie-foo');
  assert.deepEqual(ready(nested, '--extension', 'foo').messages, ['from diarie-foo']);
});

test('a package that cannot be used says why', t => {
  const root = project(t);
  const missing = ready(root, '--extension', 'gone');
  assert.equal(missing.code, 'ECONFIG');
  assert.match(missing.error ?? '', /diarie-gone is not installed.*npm install --save-dev diarie-gone/);

  install(root, 'diarie-broken', { body: 'import "not-there";\nexport default {};' });
  const broken = ready(root, '--extension', 'broken');
  assert.equal(broken.code, 'ECONFIG');
  assert.match(broken.error ?? '', /not-there/);

  install(root, 'diarie-liar', { name: 'liggare' });
  assert.match(ready(root, '--extension', 'liar').error ?? '', /diarie-liar calls itself "liggare"/);

  install(root, 'diarie-empty', { body: 'export default {};' });
  assert.equal(ready(root, '--extension', 'empty').code, 'ECONFIG');

  // Known limit of `plugin-importer`, so CONTRACT.md asks for the `default` condition.
  install(root, 'diarie-esm', { exports: { 'import': './index.js' } });
  assert.match(ready(root, '--extension', 'esm').error ?? '', /exports/);

  install(root, 'evil');
  assert.equal(ready(root, '--extension', 'diarie-../../evil').code, 'EUSAGE');
});

test('an extension that is given up on cannot keep the process running', t => {
  const root = project(t);
  const body = "export default { name: 'stuck', contribute: () => new Promise(() => { setInterval(() => {}, 1000); }) };";
  install(root, 'diarie-stuck', { body });
  // The limit is for reading the project too, which can take a while on a busy machine.
  const script = `
    import { loadProject } from 'diarie';
    import { hasTimedOut } from ${JSON.stringify(new URL('../../lib/extensions-limit.js', import.meta.url).href)};
    import { exitOnceWritten } from ${JSON.stringify(new URL('../../lib/utils/exit.js', import.meta.url).href)};
    const project = await loadProject({ root: ${JSON.stringify(root)}, extensions: ['stuck'], timeout: 1000 });
    process.stdout.write('x'.repeat(200_000) + project.contributions[0].error);
    process.exitCode = 1;
    if (hasTimedOut()) exitOnceWritten();
  `;
  const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)), encoding: 'utf8', timeout: 20_000,
  });
  assert.equal(status, 1);
  assert.equal(stdout.length, 200_000 + 'Error: no answer within 1000 ms'.length);
});

test('how distinguishes missing guidance from a failed hook and preserves other sources', t => {
  const root = project(t);
  install(root, 'diarie-quiet');
  install(root, 'diarie-offline', {
    body: `export default {
      name: 'offline',
      async contribute () { return {}; },
      how () { throw Object.assign(new Error('Cannot read help'), { code: 'EOFFLINE' }); },
    };`,
  });
  const how = (/** @type {string[]} */ ...flags) => spawnSync(process.execPath, [
    cli, 'how', '--root', root, '--extension', 'quiet', ...flags,
  ], { encoding: 'utf8' });
  assert.equal(how().status, 0);
  const text = how('--extension', 'offline');
  assert.match(text.stdout, /No guidance provided/);
  assert.match(text.stdout, /Guidance unavailable.*Cannot read help/);
  assert.equal(text.status, 1, text.stdout);
  const json = how('--extension', 'offline', '--json');
  assert.equal(json.status, 1, json.stdout);
  const { extensions } = JSON.parse(json.stdout);
  assert.deepEqual(extensions[0].guidance.files, ['ROADMAP.md']);
  assert.equal(extensions[1].error, undefined);
  assert.equal(extensions[2].code, 'EOFFLINE');
  assert.match(extensions[2].error, /Cannot read help/);
});

test('validate keeps notices from both hooks in the answer, even when validation passes', t => {
  const root = project(t);
  install(root, 'diarie-notes', {
    body: `export default {
      name: 'notes',
      readSnapshot () {
        return {
          protocol: 1, provider: 'notes', scope: 'notes', facts: [],
          coverage: [{ scope: 'notes', claim: 'All notes', state: 'complete' }],
          diagnostics: [{ severity: 'notice', code: 'OLD', message: 'Keep the earlier result' }],
        };
      },
      lintTasks () {
        return { errors: [], warnings: [], notices: ['Check the\\ncommit'], fileCount: 0 };
      },
    };`,
  });
  const args = [cli, 'validate', '--root', root, '--extension', 'notes'];
  const json = spawnSync(process.execPath, [...args, '--json'], { encoding: 'utf8' });
  assert.equal(json.status, 0, json.stdout);
  const result = JSON.parse(json.stdout);
  assert.equal(result.clean, true);
  assert.deepEqual(result.notices, ['Keep the earlier result', 'Check the\ncommit']);
  const text = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Keep the earlier result/);
  assert.match(text.stdout, /Check the commit/);
  assert.match(text.stdout, /Task validation passed/);
});
