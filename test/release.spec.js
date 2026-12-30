/**
 * Exercise the workflow with a local npm stand-in. No registry or credentials.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import yaml from 'js-yaml';
import { z } from 'zod';

/** @import { TestContext } from 'node:test' */

const steps = z.array(z.object({ uses: z.string().optional(), run: z.string().optional() }));
const { env, jobs: { pack, publish }, on } = z.object({
  on: z.object({
    workflow_dispatch: z.object({
      inputs: z.object({
        'force-release': z.object({ 'default': z.string(), options: z.array(z.string()) }),
      }),
    }),
  }),
  env: z.object({ PUBLISH_PACKAGE: z.string() }),
  jobs: z.object({
    pack: z.object({ steps, 'if': z.string() }),
    publish: z.object({ steps }),
  }),
}).parse(yaml.load(readFileSync(new URL('../.github/workflows/release-please.yml', import.meta.url), 'utf8')));

test('only an explicit dispatch can select the adapter', () => {
  const choice = on.workflow_dispatch.inputs['force-release'];
  assert.equal(choice.default, 'none');
  assert.deepEqual(choice.options, ['none', 'diarie', 'diarie-liggare']);
  assert.ok(env.PUBLISH_PACKAGE.includes("inputs.force-release == 'diarie-liggare' && 'diarie-liggare' || 'diarie'"));
  assert.ok(pack.if.includes("needs.release_please.outputs.releaseCreated == 'true'"));
});

test('the job that may publish runs nothing else', () => {
  assert.deepEqual(publish.steps.map(({ run, uses }) => uses?.split('@')[0] ?? typeof run), ['actions/setup-node', 'actions/download-artifact', 'string']);
});

/** @typedef {{ calls: string[], status: number | null, stderr: string }} RunResult */

/**
 * @param {TestContext} t
 * @returns {{ dir: string, tarballs: string, run: (script: string | undefined, name: string, cwd: string, version?: string, current?: string) => RunResult }}
 */
function releaseFixture (t) {
  const dir = mkdtempSync(join(tmpdir(), 'diarie-release-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const log = join(dir, 'log');
  writeFileSync(join(bin, 'npm'), `#!/bin/sh
    set -e
    echo "$@" >> "$LOG"
    case "$1" in
      pack)
        case "$2" in --workspace=diarie-liggare) name=diarie-liggare;; *) name=diarie;; esac
        mkdir -p package
        printf '{"name":"%s","version":"1.0.0"}' "$name" > package/package.json
        tar -czf "tarballs/$name-1.0.0.tgz" package ;;
      view)
        case "$2" in diarie-liggare) answer="$CURRENT";; *) answer="$VERSION";; esac
        if [ "$answer" = has ]; then echo '"1.0.0"'
        else printf '{"error":{"code": "%s"}}' "$answer"; exit 1; fi ;;
      publish) exit 0 ;;
      *) exit 1 ;;
    esac
  `, { mode: 0o755 });
  const tarballs = join(dir, 'tarballs');

  /**
   * @param {string | undefined} script
   * @param {string} name
   * @param {string} cwd
   * @param {string} [version]
   * @param {string} [current]
   * @returns {RunResult}
   */
  function run (script, name, cwd, version = 'E404', current = 'has') {
    assert.ok(script);
    rmSync(log, { force: true });
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env, CURRENT: current, LOG: log, PATH: `${bin}${delimiter}${process.env['PATH']}`, PUBLISH_PACKAGE: name, VERSION: version,
      },
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    return { calls, status: result.status, stderr: result.stderr };
  }

  return { dir, run, tarballs };
}

const packScript = pack.steps.find(({ run }) => run?.includes('npm pack'))?.run;
const publishScript = publish.steps.at(-1)?.run;

for (const name of ['diarie', 'diarie-liggare']) {
  test(`pack, query and publish only ${name}`, t => {
    const { dir, run, tarballs } = releaseFixture(t);
    const packed = run(packScript, name, dir);
    assert.equal(packed.status, 0, packed.stderr);
    const adapter = name === 'diarie-liggare';
    assert.deepEqual(packed.calls, [`pack ${adapter ? '--workspace=diarie-liggare ' : ''}--pack-destination tarballs`]);

    const query = `view ${name}@1.0.0 version --json`;
    const bootstrap = 'view diarie-liggare version --json';
    const command = `publish ./${name}-1.0.0.tgz --provenance --access public`;
    const missing = run(publishScript, name, tarballs);
    assert.equal(missing.status, 0, missing.stderr);
    assert.deepEqual(missing.calls, adapter ? [query, bootstrap, command] : [query, command]);

    const existing = run(publishScript, name, tarballs, 'has');
    assert.equal(existing.status, 0, existing.stderr);
    assert.deepEqual(existing.calls, [query]);

    const offline = run(publishScript, name, tarballs, 'ECONNREFUSED');
    assert.equal(offline.status, 1);
    assert.deepEqual(offline.calls, [query]);

    if (adapter) {
      const first = run(publishScript, name, tarballs, 'E404', 'E404');
      assert.equal(first.status, 1);
      assert.deepEqual(first.calls, [query, bootstrap]);
    }
  });
}

test('mismatched and extra tarballs stop before any registry access', t => {
  const { dir, run, tarballs } = releaseFixture(t);
  assert.equal(run(packScript, 'diarie-liggare', dir).status, 0);
  const wrong = run(publishScript, 'diarie', tarballs);
  assert.equal(wrong.status, 1);
  assert.deepEqual(wrong.calls, []);

  writeFileSync(join(tarballs, 'diarie-1.0.0.tgz'), '');
  const extra = run(publishScript, 'diarie-liggare', tarballs);
  assert.equal(extra.status, 1);
  assert.deepEqual(extra.calls, []);
});
