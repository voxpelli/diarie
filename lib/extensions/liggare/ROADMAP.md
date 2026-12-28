# Liggare extension roadmap

Diarie can use the Liggare ledger for its primary checklist or a separate
reminders view. These follow-ups track how upstream coverage and evaluation can
improve both modes. See the [extension README](./README.md) for current behavior.

## Next

* [ ] Surface posting coverage when [Liggare #8](https://github.com/voxpelli/liggare-mcp/pull/8)
  ships `due_todos.capped`. A capped posting can still contain useful TODOs.
  An empty result from it leaves the checklist incomplete even after all pages
  have been read.
* [ ] Evaluate [Liggare #32](https://github.com/voxpelli/liggare-mcp/issues/32)
  for a fresh, stateless checklist with explicit coverage. Keep the saved
  ledger available for the reminders view.
* [ ] Consider dogfooding [Liggare #39](https://github.com/voxpelli/liggare-mcp/issues/39)
  after the shared spec in [#41](https://github.com/voxpelli/liggare-mcp/issues/41)
  defines source locations, evidence and diagnostic statuses.
