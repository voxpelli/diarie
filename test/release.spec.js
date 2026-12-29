/**
 * The step that publishes, run with an `npm` that only writes down what it is asked.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';

import yaml from 'js-yaml';
import { z } from 'zod';

const step = z.object({ uses: z.string().optional(), run: z.string().optional() });
const { jobs: { publish } } = z.object({
  jobs: z.object({ publish: z.object({ steps: z.array(step) }) }),
}).parse(yaml.load(readFileSync(new URL('../.github/workflows/release-please.yml', import.meta.url), 'utf8')));

test('the job that may publish runs nothing else', () => {
  assert.deepEqual(publish.steps.map(({ run, uses }) => uses?.split('@')[0] ?? typeof run), ['actions/setup-node', 'actions/download-artifact', 'string']);
});

test('it publishes what npm does not have, and stops when npm cannot say', t => {
  const dir = mkdtempSync(join(tmpdir(), 'diarie-release-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const log = join(dir, 'log');
  writeFileSync(join(bin, 'npm'), `#!/bin/sh
    if [ "$1" = publish ]; then echo "$@" >> '${log}'; exit; fi
    case "$2" in diarie@*) answer="$ROOT";; *) answer="$LIGGARE";; esac
    if [ "$answer" = has ]; then echo '"1.0.0"'; else printf '{\\n  "error": {\\n    "code": "%s"\\n  }\\n}\\n' "$answer"; exit 1; fi
  `, { mode: 0o755 });
  mkdirSync(join(dir, 'package'));
  for (const name of ['diarie', 'diarie-liggare']) {
    writeFileSync(join(dir, 'package', 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
    execFileSync('tar', ['-czf', `${name}-1.0.0.tgz`, 'package'], { cwd: dir });
  }

  const root = 'publish ./diarie-1.0.0.tgz --provenance --access public';
  const liggare = root.replace('diarie', 'diarie-liggare');
  for (const [ROOT, LIGGARE, status, published] of /** @type {const} */ ([
    ['E404', 'E404', 0, [root, liggare]],
    ['has', 'E404', 0, [liggare]],
    ['has', 'has', 0, []],
    ['ECONNREFUSED', 'E404', 1, []],
  ])) {
    rmSync(log, { force: true });
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', publish.steps.at(-1)?.run ?? ''], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, LIGGARE, PATH: `${bin}${delimiter}${process.env['PATH']}`, ROOT },
    });
    assert.equal(result.status, status, result.stderr);
    assert.deepEqual(existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [], published);
  }
});
