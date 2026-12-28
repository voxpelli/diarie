# Diarie Liggare extension

Show due code TODOs alongside Diarie readiness results. Install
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
dependencies explicitly, and is loaded through the same package name resolution path
available to third-party extensions.

A missing ledger is `ENOSOURCE`; an unreadable, invalid, or incomplete existing ledger
is `EREAD`. A failed reminder contribution is reported as `ELIGGARE` while the core
project result remains available.

See the [extension roadmap](./ROADMAP.md) for upstream coverage follow-ups.
