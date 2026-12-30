# Contributing to diarie

Development happens on [Tangled](https://tangled.org/voxpelli.com/diarie).
Please use it for both issues and pull requests so the discussion stays in one place.
The [GitHub mirror](https://github.com/voxpelli/diarie) runs the release workflow.

* **Report a bug or request a feature:**
  [file an issue on Tangled](https://tangled.org/voxpelli.com/diarie/issues).
* **Propose a change:** open a pull request against the
  [Tangled repository](https://tangled.org/voxpelli.com/diarie).

## Before you start

`diarie` is intentionally small — a _reader_ over existing Markdown roadmaps, YAML task graphs and
installed extensions, with no Diarie-owned daemon or database, sync protocol or git hooks.
Sources return protocol-1 snapshots of declarations, observations, relations, diagnostics
and coverage. Extensions can also add reminders or [check a project rule](./examples/archive-check/README.md). Markdown
candidates never become YAML dependency facts, and loading an extension does not give Diarie ownership
of it. See `lib/extensions/CONTRACT.md` before changing an extension. `diarie-liggare` is the
external workspace conformance example.

Changes that add an opinion about your workflow (a board, a wizard, a write API, an MCP server, a
cross-tracker identity system, or inferred dependencies) are out of scope by design. If in doubt, open
an issue on Tangled to discuss before writing code.

## Working on the code

```sh
npm install
npm test    # the full gate: linting/checks, then tests
```

`npm test` is the first-class "run everything" verb; `npm run check` runs the linting/checks only. The
codebase is ESM-only with JSDoc types (`tsc` checks, never compiles) and
[neostandard](https://github.com/neostandard/neostandard) style. See
[`AGENTS.md`](./AGENTS.md) for the architecture and conventions.

Property tests use `fast-check` with Node's existing test runner. Replay a
failure from its reported seed and path:

```sh
FC_SEED=123 FC_PATH='0:1:2' node --test test/properties/fact-key.spec.js
```

`FC_RUNS` may raise or lower the bounded run count for local investigation.
Keep the shared replay parser in `test/properties/helpers/fast-check.js`.

## Try the packages before release

To test the checked-out versions together, pack both from the repository root
after `npm install`. Use a fresh directory outside the checkout so the consumer
cannot fall back to a workspace package. Packing runs the declaration build.

Both `npm run build` and `npm pack` put declarations in `dist-types/`.
You can keep editing and running `npm test` with that directory in place.
`npm run clean` removes it. If an earlier build left declarations beside the
JavaScript in `lib/`, remove those generated files once. Keep the handwritten
`*-types.d.ts` files.

```sh
preview=$(mktemp -d)
npm pack --pack-destination "$preview"
npm pack --workspace diarie-liggare --pack-destination "$preview"
(
  cd "$preview" || exit 1
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --ignore-scripts ./diarie-*.tgz
  printf '%s\n' '# Release' '' '- [ ] Check the archive' > ROADMAP.md
  ./node_modules/.bin/diarie ready --strict
  node --input-type=module -e '
    import { computeReady, loadProject } from "diarie"
    console.log(computeReady(await loadProject()).items)
  '
  ./node_modules/.bin/diarie how --only liggare
)
```

The CLI and library should both point to `ROADMAP.md` line 3. The last
command should explain Liggare without starting a server. Reading its
candidates also requires a ledger and `liggare-mcp` on PATH. The preview
directory holds the tarballs and the installed project. Nothing is published.

## Publish a package

[Release Please](.github/workflows/release-please.yml) tracks both versions.
A new root release on `main` publishes only `diarie` to npm. An extension
release can have a GitHub tag before it is on npm.

For the first `diarie-liggare` release, wait until Liggare is available and
a published `diarie` satisfies the extension's peer dependency. Publish the
tested extension tarball by hand, then configure its npm trusted publisher
for `voxpelli/diarie`, workflow `release-please.yml`, environment `npm`.

For subsequent extension releases or a retry, run **Release Please** on
`main` in GitHub Actions. The `force-release` choice selects one package.

* `none` runs normal Release Please automation.
* `diarie` publishes the root package only.
* `diarie-liggare` publishes the extension only.

Selecting a package uses its current version on `main` and skips the release
bot. An existing version on npm is left alone.
