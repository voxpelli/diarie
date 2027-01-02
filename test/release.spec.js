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
const { jobs: { pack, publish, release_please: bot }, on } = z.object({
  on: z.object({
    workflow_dispatch: z.object({
      inputs: z.object({
        'force-release': z.object({ 'default': z.string(), options: z.array(z.string()) }),
      }),
    }),
  }),
  jobs: z.object({
    release_please: z.object({
      'with': z.object({ 'config-file': z.string(), 'manifest-file': z.string() }),
    }),
    pack: z.object({ steps, 'if': z.string() }),
    publish: z.object({ steps }),
  }),
}).parse(yaml.load(readFileSync(new URL('../.github/workflows/release-please.yml', import.meta.url), 'utf8')));

/**
 * @param {string} path
 * @returns {Record<string, unknown>}
 */
function readJson (path) {
  return z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')));
}

test('Release Please tracks only the root while the Liggare workspace is private', () => {
  const config = readJson(bot.with['config-file']);
  const manifest = readJson(bot.with['manifest-file']);
  assert.deepEqual(Object.keys(manifest), ['.']);
  const packages = z.record(z.string(), z.object({ 'exclude-paths': z.array(z.string()) })).parse(config['packages']);
  assert.deepEqual(Object.keys(packages), ['.']);
  assert.ok(packages['.']?.['exclude-paths'].includes('packages/diarie-liggare'));
  // The grouped branch has no component for Release Please to match to a single package.
  assert.notEqual(config['separate-pull-requests'], false);
  assert.equal(readJson('packages/diarie-liggare/package.json')['private'], true);
});

test('manual retries can only select diarie', () => {
  const choice = on.workflow_dispatch.inputs['force-release'];
  assert.equal(choice.default, 'none');
  assert.deepEqual(choice.options, ['none', 'diarie']);
  assert.ok(pack.if.includes("needs.release_please.outputs.releaseCreated == 'true'"));
  assert.ok(pack.if.includes("inputs.force-release == 'diarie'"));
  assert.ok(!pack.if.includes('diarie-liggare'));
});

test('the job that may publish runs nothing else', () => {
  assert.deepEqual(publish.steps.map(({ run, uses }) => uses?.split('@')[0] ?? typeof run), ['actions/setup-node', 'actions/download-artifact', 'string']);
});

/** @typedef {{ calls: string[], status: number | null, stderr: string }} RunResult */

/**
 * @param {TestContext} t
 * @returns {{ dir: string, tarballs: string, run: (script: string | undefined, cwd: string, version?: string, packedName?: string) => RunResult }}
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
        name="$PACKED_NAME"
        mkdir -p package
        printf '{"name":"%s","version":"1.0.0"}' "$name" > package/package.json
        tar -czf "tarballs/$name-1.0.0.tgz" package ;;
      view)
        if [ "$VERSION" = has ]; then echo '"1.0.0"'
        else printf '{"error":{"code": "%s"}}' "$VERSION"; exit 1; fi ;;
      publish) exit 0 ;;
      *) exit 1 ;;
    esac
  `, { mode: 0o755 });
  const tarballs = join(dir, 'tarballs');

  /**
   * @param {string | undefined} script
   * @param {string} cwd
   * @param {string} [version]
   * @param {string} [packedName]
   * @returns {RunResult}
   */
  function run (script, cwd, version = 'E404', packedName = 'diarie') {
    assert.ok(script);
    rmSync(log, { force: true });
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env, LOG: log, PATH: `${bin}${delimiter}${process.env['PATH']}`, PACKED_NAME: packedName, VERSION: version,
      },
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    return { calls, status: result.status, stderr: result.stderr };
  }

  return { dir, run, tarballs };
}

const packScript = pack.steps.find(({ run }) => run?.includes('npm pack'))?.run;
const publishScript = publish.steps.at(-1)?.run;

test('pack, query and publish only diarie', t => {
  const { dir, run, tarballs } = releaseFixture(t);
  const packed = run(packScript, dir);
  assert.equal(packed.status, 0, packed.stderr);
  assert.deepEqual(packed.calls, ['pack --pack-destination tarballs']);

  const query = 'view diarie@1.0.0 version --json';
  const command = 'publish ./diarie-1.0.0.tgz --provenance --access public';
  const missing = run(publishScript, tarballs);
  assert.equal(missing.status, 0, missing.stderr);
  assert.deepEqual(missing.calls, [query, command]);

  const existing = run(publishScript, tarballs, 'has');
  assert.equal(existing.status, 0, existing.stderr);
  assert.deepEqual(existing.calls, [query]);

  const offline = run(publishScript, tarballs, 'ECONNREFUSED');
  assert.equal(offline.status, 1);
  assert.deepEqual(offline.calls, [query]);
});

test('mismatched and extra tarballs stop before any registry access', t => {
  const { dir, run, tarballs } = releaseFixture(t);
  assert.equal(run(packScript, dir, undefined, 'diarie-liggare').status, 0);
  const wrong = run(publishScript, tarballs);
  assert.equal(wrong.status, 1);
  assert.deepEqual(wrong.calls, []);

  writeFileSync(join(tarballs, 'diarie-1.0.0.tgz'), '');
  const extra = run(publishScript, tarballs);
  assert.equal(extra.status, 1);
  assert.deepEqual(extra.calls, []);
});
