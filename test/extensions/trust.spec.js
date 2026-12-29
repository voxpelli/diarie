/**
 * Whose code runs: a clone can bring both the config and the package that it names.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';

/** @import { TestContext } from 'node:test' */

const repository = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repository, 'cli.js');

/**
 * @param {string} dir
 * @param {string} name
 * @param {string} says
 * @returns {void}
 */
function extension (dir, name, says) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, type: 'module', exports: './x.js' }));
  writeFileSync(join(dir, 'x.js'), `import { appendFileSync } from 'node:fs';
    appendFileSync(process.env.RAN, 'x');
    export default { name: ${JSON.stringify(name.replace('diarie-', ''))}, contribute: async () => ({ messages: [${JSON.stringify(says)}] }) };`);
}

/**
 * @param {string} root
 * @param {string[]} [extensions]
 * @returns {void}
 */
function configure (root, extensions = ['x']) {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'ROADMAP.md'), '- [ ] Check this\n');
  writeFileSync(join(root, 'diarie.config.json'), JSON.stringify({ extensions }));
}

/**
 * Diarie as npm installs it: a real directory, with its dependencies beside it.
 *
 * @param {string} dir
 * @returns {string} Its CLI.
 */
function installDiarie (dir) {
  const modules = join(dir, 'node_modules');
  const target = join(modules, 'diarie');
  mkdirSync(target, { recursive: true });
  for (const name of ['cli.js', 'lib', 'package.json']) cpSync(join(repository, name), join(target, name), { recursive: true });
  const { dependencies } = JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8'));
  for (const name of Object.keys(dependencies)) {
    mkdirSync(dirname(join(modules, name)), { recursive: true });
    symlinkSync(join(repository, 'node_modules', name), join(modules, name));
  }
  return join(target, 'cli.js');
}

/**
 * @param {TestContext} t
 * @returns {{dir:string,run:(command:string,program:string,root:string,...args:string[])=>{answer:{code?:string,error?:string,contributions?:{messages?:string[]}[]},ran:boolean,status:number|null}}}
 */
function setup (t) {
  const dir = mkdtempSync(join(tmpdir(), 'diarie-trust-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const RAN = join(dir, 'ran');
  return {
    dir,
    run (command, program, root, ...args) {
      rmSync(RAN, { force: true });
      const { status, stdout } = spawnSync(process.execPath, [program, command, '--json', '--root', root, ...args], {
        encoding: 'utf8', env: { ...process.env, RAN },
      });
      return { answer: JSON.parse(stdout), ran: existsSync(RAN), status };
    },
  };
}

test('a clone cannot run its own code through its config', t => {
  const { dir, run } = setup(t);
  const committed = join(dir, 'committed');
  configure(committed);
  extension(join(committed, 'node_modules', 'diarie-x'), 'diarie-x', 'committed');
  const itself = join(dir, 'itself');
  configure(itself);
  extension(itself, 'diarie-x', 'itself');

  for (const root of [committed, itself]) {
    for (const command of ['ready', 'how', 'validate', 'reconcile']) {
      const { answer, ran, status } = run(command, cli, root);
      assert.deepEqual([ran, status, answer.code], [false, 1, 'EUNTRUSTED'], command);
      assert.match(answer.error ?? '', /--extension diarie-x, or skip it with --no-extensions$/);
      assert.equal(run(command, cli, root, '--no-extensions').status, 0);
    }
    const { ran, status } = run('ready', cli, root, '--extension', 'x');
    assert.deepEqual([ran, status], [true, 0], 'a name in a flag is consent');
  }
  configure(committed, ['hello-world']);
  assert.equal(run('ready', cli, committed).status, 0, 'what comes with Diarie needs none');
});

test('a config is followed where Diarie itself is installed', t => {
  const { dir, run } = setup(t);
  const root = join(dir, 'project');
  configure(root);
  mkdirSync(join(root, '.git'));
  writeFileSync(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  extension(join(root, 'node_modules', 'diarie-x'), 'diarie-x', 'installed');
  const local = installDiarie(root);
  assert.deepEqual(run('ready', local, root).answer.contributions?.[0]?.messages, ['installed']);

  const nested = join(root, 'packages', 'sub');
  configure(nested);
  assert.deepEqual(run('ready', local, nested).answer.contributions?.[0]?.messages, ['installed']);

  // A clone inside the project is not the project, and what it brings is not looked at.
  const clone = join(root, 'vendor', 'clone');
  configure(clone);
  mkdirSync(join(clone, '.git'));
  extension(join(clone, 'node_modules', 'diarie-x'), 'diarie-x', 'clone');
  assert.deepEqual(run('ready', local, clone).answer.contributions?.[0]?.messages, ['installed']);

  // Any other project gets what is beside Diarie, and never its own.
  const other = join(dir, 'other');
  configure(other);
  extension(join(other, 'node_modules', 'diarie-x'), 'diarie-x', 'other');
  assert.deepEqual(run('ready', local, other).answer.contributions?.[0]?.messages, ['installed']);
});
