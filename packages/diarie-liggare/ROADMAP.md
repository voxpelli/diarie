# Liggare extension roadmap

## Now

* [x] Use one read of the ledger for both open candidates and reminders, keeping
  concurrent project loads independent.

## Next

* [ ] Surface posting coverage when [Liggare #8](https://github.com/voxpelli/liggare-mcp/pull/8)
  ships `capped` for `list_todos` too.
* [ ] Use Liggare as a library, through a peer dependency, instead of starting `liggare-mcp`.
  Waits for a published package with exports and types, preferably the scanner alone
  ([Liggare #39](https://github.com/voxpelli/liggare-mcp/issues/39)). That needs no server and no
  ledger, so FIXMEs are shown as the code is now. The server stays until then.
* [ ] Evaluate [Liggare #32](https://github.com/voxpelli/liggare-mcp/issues/32)
  for a fresh stateless checklist while retaining the saved ledger for reminders.
* [ ] Consider dogfooding the shared scanner fixtures from
  [Liggare #39](https://github.com/voxpelli/liggare-mcp/issues/39) and
  [#41](https://github.com/voxpelli/liggare-mcp/issues/41).
