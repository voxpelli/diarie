# Extension contract experiments

The normative protocol is documented in [CONTRACT.md](./CONTRACT.md). This file tracks
ideas that are deliberately outside protocol 1.

## Authored Markdown metadata

Try optional namespaced IDs and explicit lifecycle metadata on Markdown checkboxes.
Keep unannotated checkboxes as observations. Compare an exact HTML comment with a visible
code span, and test title edits, moves, duplicate definitions, and explicit references.
Do not adopt a syntax that lets a renderer, heading, or file position silently become
durable identity.

## Lifecycle, ownership, and claims

Evaluate explicit pending, in-progress, deferred, failed, and cancelled state plus
separate assignee and claimant fields. Checked boxes remain the completion signal until
an experiment proves contradictory state is handled clearly. This is not part of the
protocol-1 observation role.

## Section rollups

Test progress by heading or section without certifying completion from an empty or
partially covered section. Keep any rollup as a projection, not another declaration.
Reject it if useful output requires claiming complete coverage that the source does not
have.

## Shared scanner fixtures

Continue evaluating the proposed [Liggare shared fixtures](https://github.com/voxpelli/liggare-mcp/issues/41)
against JavaScript and Rust scanners. Fixtures should cover Unicode and CRLF spans,
condition evidence, metadata absence, duplicate native IDs, and source diagnostics while
keeping scanner records distinct from Diarie facts.

## Reopening criteria

Reopen a protocol addition only with a real fixture that shows a current workflow cannot
be represented, a migration path for existing providers, validation rules, and an explicit
statement of which vision invariant becomes stronger rather than weaker.
