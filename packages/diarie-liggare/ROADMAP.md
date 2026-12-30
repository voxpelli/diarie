# Liggare extension roadmap

## Now — can a reader account for each comment?

* [ ] Compare source occurrences with ledger entries using two comments in
  the same file. Give both the message `drop fallback`, one with the condition
  `[2020-01-01]` and the other with `[+typescript]`. The
  [current ledger](https://github.com/voxpelli/liggare-mcp/blob/0f94630a562d4c99e76066720668d7f8db06ea44/lib/core/storage/content-hash.js#L9-L20)
  returned one entry for both. Changing one message gave two. Try this case
  in the [shared fixtures](https://github.com/voxpelli/liggare-mcp/issues/41)
  before treating a ledger ID as a durable source reference.
* [ ] Check a scan that stops early. [Liggare #8](https://github.com/voxpelli/liggare-mcp/pull/8)
  describes `capped` on `scan` and `due_todos`. Diarie reads `list_todos`.
  Verify whether it reports the cap before claiming coverage beyond the
  ledger. Fetching every page only establishes that the listing is complete.

## Next — when is a scanner worth adding?

* [ ] Use the duplicate example and an edit after the last scan to compare
  [stateless checks](https://github.com/voxpelli/liggare-mcp/issues/32)
  with the ledger. Keep a second reader only if it can explain a missing
  candidate without showing the same comment twice or reviving resolved work.
* [ ] Try a published scanner with types and exports when one is available.
  [The npm proposal](https://github.com/voxpelli/liggare-mcp/issues/39)
  starts private. Compare it with the [Rust proposal](https://github.com/voxpelli/liggare-mcp/issues/40)
  using the same clock, dependency evidence and source spans. Keep MCP as
  the read-only interface to saved reminders.

## Verified

* [x] Use one listing of the ledger for both open candidates and reminders,
  keeping concurrent project loads independent.
* [x] Keep the marker and condition beside a candidate. Distinguish a FIXME
  with a future condition from a comment the ledger marked due.
