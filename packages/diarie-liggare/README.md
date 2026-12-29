# Diarie Liggare extension

Show due code TODOs alongside Diarie readiness results. Install this package next to
`diarie`:

```sh
npm install --save-dev diarie diarie-liggare
```

Then install
[`liggare-mcp`](https://github.com/voxpelli/liggare-mcp) on PATH and populate a
Liggare ledger before enabling the extension.

```sh
diarie ready --extension liggare
diarie ready --extension liggare --json
```

The extension calls `due_todos` through a read-only MCP stdio session. Scanning and
experimental writes are disabled. It emits protocol-1 checklist observations with
Liggare ledger IDs as provider-local identity and source locations preserved.

Use the extension as a primary checklist source with `--source liggare`, or enable it
as a contributor with `--extension liggare`.

```sh
diarie ready --source liggare
diarie stats --source ROADMAP.md --source liggare
```

This package is the external-package conformance sample for the `diarie/extensions`
contract. It has no repository-relative imports into Diarie, declares its runtime
dependencies explicitly, and Diarie loads it by its package name, as it would any other
`diarie-*` package. The short `--source liggare` is the only thing it has for itself.

A missing ledger is `ENOSOURCE`; an unreadable, invalid, or incomplete existing ledger
is `EREAD`, and so is a missing `liggare-mcp`. A capped result is shown as partial. A failed
reminder contribution is reported as `ELIGGARE` while the core project result remains
available. A server that has not answered when Diarie's time limit is reached is stopped.

See the [extension roadmap](./ROADMAP.md) for upstream coverage follow-ups.
