# Diarie Liggare extension

Show the FIXMEs and TODOs in your code alongside Diarie readiness results.
This extension is unpublished. Follow the
[local package preview](https://github.com/voxpelli/diarie/blob/main/CONTRIBUTING.md#try-the-packages-before-release)
to install it alongside `diarie` from a checkout.

Then install
[`liggare-mcp`](https://github.com/voxpelli/liggare-mcp) on PATH and populate a
Liggare ledger before enabling the extension.

```sh
diarie ready --extension liggare
diarie ready --only liggare --json
```

| Comment                                   | Shown as          |
| ----------------------------------------- | ----------------- |
| Any `FIXME`, even with a future condition | An open candidate |
| A `TODO` or `XXX` the ledger marks due    | An open candidate |
| Other unresolved `TODO` or `XXX` comments | A reminder        |

A candidate with a condition keeps the original marker and condition in
`annotation`. For example, `TODO [+typescript] drop fallback` has the title
`drop fallback`. The condition is shown even if a FIXME became a candidate
on the strength of its marker alone.

Candidates and reminders also show the recorded scope and tags. A source
line like `FIXME: Check @voxpelli/plugin-importer for #241` can arrive as
`Check/plugin-importer for` with `@voxpelli` and `#241` stored separately.
Diarie shows `(ledger tags @voxpelli #241)` beside that message. Follow the
file and line to read the original. The tags establish neither ownership
nor an active claim. When the ledger keeps the complete message, Diarie
leaves it intact.

The extension calls only `list_todos` over MCP stdio. It disables scans and
experimental writes and leaves out resolved comments. The ledger is
`.liggare/ledger.sqlite`, or the file named in `LIGGARE_LEDGER`.

Liggare applies its schema on open. Diarie passes the server a
[read-only SQLite URI](https://www.sqlite.org/uri.html#uri_parameters)
so even a mistaken path cannot initialise a ledger in another database.
The server starts in a private temporary directory. If it creates a file
there, Diarie rejects the answer. SQLite can still create `-shm` and `-wal`
files beside an open ledger. If you see a read-only error, check the
path and schema with Liggare before retrying.

Each project load uses one listing, following its pages as needed. The checklist and
reminders use the same comments, even if a scan runs between the two hooks. A new
project load reads the ledger again. Liggare can change between pages. Diarie rejects
repeated IDs or a change in the total during paging.

Complete coverage means all the entries on file. A [scan that stopped
early](./ROADMAP.md#which-files-did-the-scanner-reach) can leave a due
TODO out of that listing. Check the scan report if you need to account
for every file. Diarie reports partial coverage if `list_todos` explicitly
returns `capped: true`.

Two comments in one file
with the same message can share a [ledger entry](https://github.com/voxpelli/liggare-mcp/blob/0f94630a562d4c99e76066720668d7f8db06ea44/lib/core/storage/content-hash.js#L9-L20)
even when their conditions differ. Check the original file if you need every
occurrence.

Liggare can also scan examples and test fixtures. Leave them out in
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
the FIXMEs. Run `liggare scan` first, or go without the extension. If only the
reminders fail, that is reported as `ELIGGARE` beside the answer. A server that has not answered when
Diarie's time limit is reached is stopped.

See the [extension roadmap](./ROADMAP.md) for upstream coverage follow-ups.
