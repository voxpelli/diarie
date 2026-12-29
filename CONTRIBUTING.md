# Contributing to diarie

Development happens on [Tangled](https://tangled.org/voxpelli.com/diarie). The
[GitHub repository](https://github.com/voxpelli/diarie) is a mirror — issues are disabled and only
collaborators can open pull requests there — so there is one place to look, not two that drift apart.

* **Report a bug or request a feature:**
  [file an issue on Tangled](https://tangled.org/voxpelli.com/diarie/issues).
* **Propose a change:** open a pull request against the
  [Tangled repository](https://tangled.org/voxpelli.com/diarie).

## Before you start

`diarie` is intentionally small — a _reader_ over existing Markdown roadmaps, YAML task graphs and
registered extension sources, with no Diarie-owned daemon or database, sync protocol or git hooks.
Source providers return protocol-1 snapshots of declarations, observations, relations, diagnostics
and coverage; contribution extensions may add read-only context such as due reminders. Markdown
candidates never become YAML dependency facts, and loading a source does not give Diarie ownership
of it. See `lib/extensions/CONTRACT.md` before changing a source package. `diarie-liggare` is the
external workspace conformance example.

Changes that add an opinion about your workflow (a board, a wizard, a write API, an MCP server, a
cross-source identity system, or inferred dependencies) are out of scope by design. If in doubt, open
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
