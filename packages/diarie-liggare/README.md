# Diarie Liggare extension

Show the FIXMEs and TODOs in your code alongside Diarie readiness results. Install this package next to
`diarie`:

```sh
npm install --save-dev diarie diarie-liggare
```

Then install
[`liggare-mcp`](https://github.com/voxpelli/liggare-mcp) on PATH and populate a
Liggare ledger before enabling the extension.

```sh
diarie ready --extension liggare
diarie ready --only liggare --json
```

| Comment                             | Shown as          |
| ----------------------------------- | ----------------- |
| `FIXME`, and any `TODO` that is due | An open candidate |
| Any other `TODO` or `XXX`           | A reminder        |

What is resolved in Liggare is left out. The extension calls `list_todos` through a read-only MCP
stdio session, with scanning and experimental writes disabled. So it shows the code as of the last
`liggare scan`. The ledger is `.liggare/ledger.sqlite`, or the path in `LIGGARE_LEDGER`.

Each project load uses one listing, following its pages as needed. The checklist and
reminders use the same comments, even if a scan runs between the two hooks. A new
project load reads the ledger again. Liggare can change between pages. Diarie rejects
repeated IDs or a change in the total during paging.

What Liggare scans is what is shown, example files and test fixtures too. Leave them out in
every scan, from the first one:

```sh
liggare scan --exclude 'examples/'
```

What the ledger already has from an excluded file stays open, and a scan without the option adds it again.

This package is the external-package conformance sample for the `diarie/extensions`
contract. It has no repository-relative imports into Diarie, declares its runtime
dependencies explicitly, and Diarie loads it by its package name, as it would any other
`diarie-*` package.

A missing ledger is `ENOSOURCE`; an unreadable, invalid, or incomplete existing ledger
is `EREAD`, and so is a missing `liggare-mcp`. Both stop the run, since the answer would be missing
the FIXMEs. Run `liggare scan` first, or go without the extension. A capped result is shown as partial. If only the
reminders fail, that is reported as `ELIGGARE` beside the answer. A server that has not answered when
Diarie's time limit is reached is stopped.

See the [extension roadmap](./ROADMAP.md) for upstream coverage follow-ups.
