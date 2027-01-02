# Liggare extension roadmap

## Now — can a reader account for each comment?

* [ ] Test both orders of the comments below in the
  [shared fixtures](https://github.com/voxpelli/liggare-mcp/issues/41).
  Check which message, condition, line and tags survive a scan and which
  work appears due. Try moving a comment before scanning again.
* [ ] Look for a way to identify the root and extent of a scan from the
  same MCP read as its entries. Try a full scan followed by a limited one.
  Can a reader tell which entries came from which scan? Until then,
  keep coverage scoped to the ledger.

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

### Which files did the scanner reach?

* [x] Compare a capped and a full scan on [Liggare PR #8](https://github.com/voxpelli/liggare-mcp/pull/8).
  At [1fce169](https://github.com/voxpelli/liggare-mcp/blob/1fce1693f1e028be3ef14aa200a329542d7d4124/lib/mcp/zod-schemas.js#L84-L93),
  `list_todos` omits `capped`. A successful last page answers only
  whether the ledger has more entries.

In a two-file project, `a.js` had a future TODO and `b.js` had a due one.
We kept the same ledger and ran the scans in order.

| Files examined | Ledger entries | Due candidates | Reminders | `due_todos.capped` from project root |
| -------------- | -------------: | -------------: | --------: | ------------------------------------ |
| First only     |              1 |              0 |         1 | true                                 |
| Both           |              2 |              1 |         1 | false                                |
| First only     |              2 |              1 |         1 | true                                 |

Every listing had `truncated: false`. In the third run the second file's
earlier entry survived. Asking `due_todos` from a different directory
returned `capped: false` all three times. Its answer depends on the
[server's working directory](https://github.com/voxpelli/liggare-mcp/blob/1fce1693f1e028be3ef14aa200a329542d7d4124/lib/mcp/tools.js#L295-L309).
Diarie starts the server away from the project. A second call would have
hidden the limit.

### Can reversing two lines change what is due?

```js
// TODO(billing) [2020-01-01]: check the fallback @daisy !p1 #payments
// TODO [2099-01-01]: check the fallback @mika
```

In the [current ledger](https://github.com/voxpelli/liggare-mcp/blob/0f94630a562d4c99e76066720668d7f8db06ea44/lib/core/storage/content-hash.js#L9-L20)
these lines in one file shared an entry. In this order Diarie showed a
reminder tagged `@mika`. In reverse order it showed a due candidate tagged
`@daisy` with the same ledger ID. Changing one message gave two entries.
Moving a line without scanning left the old location in the ledger.
Complete ledger coverage cannot establish that every occurrence was read.

On [PR #8](https://github.com/voxpelli/liggare-mcp/commit/756a19285a3bb39d7bf75254fe868061d38542d9)
the names stayed in the messages, so the two entries survived. We tried
again without either name, `!p1` or `#payments`. Both versions kept just
the last occurrence. The scope and the dates did not keep them separate.
Moving both lines down one line and scanning again changed the surviving
location without changing its ID.

### Who is named in the comment?

The [scanner cases](https://github.com/voxpelli/diarie/blob/25fbf55bcec9bea790009057927b2b740bfc13d0/packages/diarie-liggare/test/fixtures/recorded-tags.json)
record the [main scanner](https://github.com/voxpelli/liggare-mcp/tree/0f94630a562d4c99e76066720668d7f8db06ea44/lib/core/scanner)
and [PR #8 scanner](https://github.com/voxpelli/liggare-mcp/tree/1fce1693f1e028be3ef14aa200a329542d7d4124/lib/core/scanner)
outputs for four source lines. Both LF and CRLF gave those results.
The first scanner extracted a name from a scoped package and an area
from an issue reference. The second kept both in the message.

* [x] Preserve recorded tags and scope in the checklist and reminders.
  Leave assignment to the person who can read the original.

* [x] Use one listing of the ledger for both open candidates and reminders,
  keeping concurrent project loads independent.

* [x] Keep the marker and condition beside a candidate. Distinguish a FIXME
  with a future condition from a comment the ledger marked due.
