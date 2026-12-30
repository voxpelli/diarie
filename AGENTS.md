# Working on Diarie

Diarie reads project roadmaps, YAML task graphs, and what optional extensions add.
The npm package exposes the `diarie` CLI and a JavaScript library, including the
`diarie/schema` and `diarie/extensions` subpaths. Read [CONTRIBUTING.md](./CONTRIBUTING.md) for the
contribution workflow and [ROADMAP.md](./ROADMAP.md) for current plans.

## Working with project data

The [example skill](skills/diarie/SKILL.md) describes the workflow for a project
using Diarie. In this checkout, use `node cli.js` to run the local source.

* Run `diarie how` to see the extensions in use and their Markdown coverage.
  In this repository both Markdown and YAML are read by default. Choose
  `diarie how --only roadmap` for only the roadmap or
  `diarie how --only diarium` for only the task graph.
* Edit the original files. Use Markdown headings to organise checklist items.
  Unchecked boxes are open candidates. Use the YAML graph for explicit states
  and dependencies, and use `validate` to check the source after an edit.
* The repository tracks plans in `ROADMAP.md` and explicit dependencies in the
  YAML task store. Coordinate concurrent YAML edits per file so each slug has
  one writer.

## Development checks

* `npm test` runs the full gate. Run it before finishing a code change.
* `npm run check` runs linting, types, Markdown and repository checks.
  `npm run test:node` runs the Node tests. CI runs these separately.
  Keep tests outside the `check:*` scripts.
* `npm run build` emits type declarations using `declaration.tsconfig.json`.
  Packaging also runs this build. Emit into `dist-types/` so subsequent checks
  resolve the JavaScript in `lib/`. Workspaces inherit the root type paths.
  Handwritten ambient `*-types.d.ts` files are source.
* `npm run serve` previews the development website. Brand builds generate
  `brand-dist/`, and the Pages workflow checks that output. Keep mutating
  brand generators out of the test gate.

## Architecture and conventions

* Use ESM and JSDoc types. Follow the repository ESLint configuration and
  narrow `unknown` with type guards. Put Node tests in `test/**/*.spec.js`
  and extension tests under `test/extensions/`.
* Property tests live under `test/properties/` and complement, rather than
  replace, named example and characterization tests. Use them for
  always/never or metamorphic claims, await every `fc.assert`, prefer
  constrained construction over filters, and avoid full-output assertions
  when a smaller invariant is the contract. Read replay parameters from the
  shared helper and preserve `FC_SEED`/`FC_PATH` from failures.
* Phantom string brands are minted, not detected at runtime. A branded value
  must go through one validated mint function that returns the
  literal-preserving generic type, with the one unavoidable JSDoc cast and
  narrowly explained `ast-grep-ignore` kept inside that function. Call sites
  must use the mint function; do not add inline casts or name a non-emptiness
  check `isBrandedValue`, since runtime validation cannot prove nominal
  provenance.
  Diarium `nsId` minting and protocol `FactKey` display minting are distinct
  boundaries: protocol identity uses the structured `{ namespace, id }` pair,
  while `namespace/id` remains a human-facing display.
* `lib/project.js` resolves which project and extensions to read, and composes them. The Markdown
  provider reads checkboxes and follows links to local nested roadmaps. There
  is one kind of extension, loaded in `lib/extensions.js`: `readSnapshot()`
  states tasks, `contribute()` adds information and `lintTasks()` checks project rules.
  An extension can provide any combination. Pass the frozen projection of
  the selected sources to both contributions and rules. Only snapshots can
  affect readiness. Run rules during validation and contributions during reads.
* `lib/extensions-packages.js` is the only place that turns a name into a
  package. A project's config may only load code from the project when Diarie is installed in
  it; a name in a flag is consent. Check names there before `plugin-importer` sees them, and give no
  package its own exception in core. Hold every extension to `checkExtension()`.
* Core `lib/schema.js`, `lib/ids.js`, `lib/ready.js`, and `lib/validate.js`
  own tracker-neutral task meaning, IDs, readiness, statistics, and semantic
  validation. `lib/project-compute.js` adds mixed presentation without
  teaching core task semantics about Markdown.
* Everything YAML/storage-specific belongs under `lib/extensions/diarium/`.
  Its `schema.js` owns the `diarium/` / `.diarium/` pair, `store/` owns
  discovery, YAML/frontmatter I/O and store errors, `migrate/` owns bootstrap
  serialization, and `validate.js` owns whole-store validation orchestration.
  Do not restore YAML parsers, store paths, or migration writes to core.
* Separate flag parsing, work, and formatting in CLI commands. Keep flag groups
  in `lib/flags/`. Preserve validation order where callers rely on it. For
  example, `ready` resolves the store before validating `--filter`.
  `migrate` has its own argument parser and reporting in
  `lib/extensions/diarium/migrate/`.
* For a valid graph, a pending task is ready once its dependencies and child
  tasks are complete, unless it carries the `epic` label. Documents, decisions,
  and milestones have their own types. Use labels for distinctions such as
  bug or feature. Checklists offer open candidates independently.
* Changes to `.gitignore` can alter Markdown and ast-grep lint scope. Use
  `npm run fix:md` to format Markdown when needed.

## Results and errors

A missing or unreadable source must be distinguishable from an empty one.
Report dropped input and explain how it affects the result. Put information
that callers must act on in stdout and reflect it in the exit status.

For a result on exit 0 or 2, put every diagnostic in the answer. Use
`jsonReport()` to repeat warnings and errors from that answer on stderr.
Plain text should say them once on stdout. Keep operational failures at
the command boundary.

Print text from a project, an extension or an error through `plainText()` in
`lib/utils/plain-text.js`. It always gives one line, so clean each value or line before
joining them. `plainLines()` is only for error bodies, stacks and the `migrate` report.
JSON keeps the original, and goes through `jsonOut()`.

* `0` means success.
* `1` means an input, configuration, read, or operational error. With `--json`, report errors on
  stdout with their machine-readable code, such as `ENOSTORE` or `EUSAGE`.
  A failed store write uses `EWRITE`. Keep reports off stdout until the write succeeds.
  Reserve `EINTERNAL` for unexpected failures. Keep stack traces on stderr.
* `2` means the operation found an invalid result, such as a validation failure
  or a readiness check with `--strict`. Reserve it for `ResultError` and use the
  exit helper in `lib/utils/exit.js` so stdout can finish writing.
* A discovered root inside `CLAUDE_PLUGIN_ROOT` must be refused with
  `EPLUGINSTORE`. Explicit `--root` or `DIARIUM_ROOT` is intentional selection
  and remains an override; explicit `--only diarium` alone is not.

## Repository and releases

Tangled is the contribution home. GitHub hosts the release workflow and npm
publishing runs through release-please. Check `git remote -v` before using a
remote, since names and push targets vary by checkout. Push only when explicitly
authorised for the task. Use the release workflow for publishing.
