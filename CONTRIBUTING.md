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

## Preview plan changes

Open **Artifacts → Diarie** on a GitHub pull request. If the tab is missing,
enable [Pull Request Artifacts](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/adding-artifacts-to-a-pull-request)
in your account’s feature preview. The **Diarie preview** workflow also saves
`diarie.html`, `diarie.md` and `diarie.json` in a ZIP for 14 days.
The run summary links to it.
Use the download for forks, Dependabot or reports too large to embed.

The Markdown report uses headings and lists throughout. You can scan the
source directly or use your editor’s outline to jump to a change.

The HTML report follows your system theme. Use the sun or moon in the header
to switch this view to light or dark. The monitor restores the system
setting. Printing always uses a light background.

Single changes open in full. For larger comparisons, select an outcome
to fold or unfold its group, then select an item to inspect the evidence.
You can keep several items open. Larger reports start with groups folded
and separate roadmap changes by file. **Jump to a change** lists titles
and opens the selected change even inside a folded group.

Wider screens compare values side by side. Narrow screens stack them.

When a task becomes ready, the report names completed dependencies and
child tasks if they still belong to the task and explain the transition.
If a relationship disappeared, compare the two lists instead.

The report compares the merge base with the exact head commit. Both reads
use the same built-in readers with project configuration disabled. A task
can become ready when another task changes. Follow a blocking task’s ID to
its change in the report. To find a task in the linked YAML file, search
for the part of its ID after the slash.

Checklist lines have no stable IDs, so a move or rewrite can appear as a
removal and an addition. When a whole roadmap leaves the comparison, the
report cites the previous link. That says nothing about whether the work
was completed. A broken link or invalid input can prevent a comparison.

To reproduce the report locally, start from a clean PR checkout after
`npm install`. Change `origin/main` if the PR targets another branch.

```sh
before=$(git merge-base origin/main HEAD)
preview=$(mktemp -d)
git worktree add --detach "$preview/base" "$before"
node cli.js diff "$preview/base"
node cli.js diff "$preview/base" --html > "$preview/diarie.html"
node cli.js diff "$preview/base" --markdown > "$preview/diarie.md"
node cli.js diff "$preview/base" --json > "$preview/diarie.json"
git worktree remove "$preview/base"
echo "$preview/diarie.html"
```

Local reports cite paths in the two directories. The workflow adds
GitHub links pinned to the two commits and generates all three formats from
one comparison.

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

[Release Please](.github/workflows/release-please.yml) releases only `diarie`.
A new release on `main` publishes it to npm. To retry, run **Release Please**
on `main` in GitHub Actions with `force-release` set to `diarie`. This skips
the bot and uses the version on `main`. An existing npm version is left alone.
The default choice, `none`, runs normal release automation.

Keep `diarie-liggare` private until Liggare is available and a published
`diarie` satisfies the extension's peer dependency. The
[local preview](#try-the-packages-before-release) works without a GitHub
release or an npm publication. Track the first release in Diarium task
`diarie-lpb`.
