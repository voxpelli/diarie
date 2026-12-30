# Markdown workflow research

These are candidates for experiments. Ordinary Markdown remains usable with
the checklist reader. The examples below illustrate proposed semantics.

## Authored IDs and state

* [ ] Prototype an optional metadata suffix on native GitHub task-list items.
  Try an exact, namespaced HTML comment at the end of the first paragraph.
  Compare it with a visible code span for authors who want metadata in rendered
  Markdown. Keep the unannotated checklist behavior.
* [ ] Test explicit IDs through title edits and moves between headings and files.
  Keep authored identity separate from file and line provenance, issue links,
  and Liggare ledger IDs. Define ID scope and report duplicate definitions with
  both locations. A reference does not create another definition.
* [ ] Try explicit pending, in-progress, and deferred states on unchecked boxes.
  Keep checked boxes as the completion signal. Settle how failed and cancelled
  work should render before adopting those states. Report contradictions between
  checkbox and explicit state.
* [ ] Keep assignment distinct from claiming. An assignee can own pending work.
  An active claim carries lifecycle state and can have a claimant and timestamp.

```md
- [ ] Rotate signing keys <!-- diarie id=rotate-keys state=pending assignee=daisy -->
```

## Epics from headings and roadmaps

* [x] Separate the choice of which files to read from the links people
  maintain for navigation. [Limit the scope](./README.md#limit-the-read-to-named-files)
  when a package links back to a monorepo.
* [x] Count open and checked items by file and heading path in `stats --sections`
  without certifying completion from an empty or partially covered section.
* [ ] Try an explicitly declared epic on a heading. Use its ID for containment
  across files. Keep ordinary heading categories and navigation links useful.
  Resolve explicit parents within the selected sources and check for cycles.
* [ ] Test shared sub-roadmaps, circular navigation, duplicate heading titles,
  and moving or renaming an epic without changing its ID.

```md
## Key rotation <!-- diarie id=rotation kind=epic -->

[Signer work](signer/ROADMAP.md)
```

The child can declare its relationship on its own heading.

```md
# Signer work <!-- diarie id=signer kind=epic parent=rotation -->
```

The parent roadmap link and the explicit containment edge have separate roles.
The md-wiki-vec control links to a package roadmap that does not gate the parent
release. Links can also lead back to the original roadmap.
See the [md-wiki-vec release lanes](https://github.com/voxpelli/md-wiki-vec/blob/fc0f1132fb149cc5411407495c7cac1102b27545/ROADMAP.md#L87)
and the [code-wiki-vec roadmap](https://github.com/voxpelli/md-wiki-vec/blob/fc0f1132fb149cc5411407495c7cac1102b27545/docs/code-wiki-vec/ROADMAP.md#L1436).

## Shared extraction and validation

* [ ] Explore an observation contract with Liggare’s proposed
  [JavaScript scanner](https://github.com/voxpelli/liggare-mcp/issues/39),
  [Rust scanner](https://github.com/voxpelli/liggare-mcp/issues/40), and
  [shared conformance fixtures](https://github.com/voxpelli/liggare-mcp/issues/41).
  A useful shared seam would carry raw text, source spans with explicit units,
  condition evidence, diagnostics, and optional metadata from the authoring
  adapter. Scan fixtures can share expected records while using different
  syntax for code TODOs and Markdown checkboxes.
* [ ] Test Unicode and CRLF spans, ordinary mentions and issue references,
  metadata absence, and authored IDs across edits. Keep fixture case IDs,
  provider provenance and authored work IDs distinct.
* [ ] If another provider emits graph tasks, validate provider syntax before
  normalisation and validate shared identities, references and cycles once on
  the combined graph. Keep YAML-specific parsing and `lintTasks` available
  for legacy input. Checklist observations that reference a task do not define
  a second graph node.

Liggare’s legacy `@assignee` sub-tag is an observed author annotation.
`TODO(scope):` describes a subject, while package ownership identifies the
manifest used for expiry evidence. The open [scanner PR](https://github.com/voxpelli/liggare-mcp/pull/8)
drops free-text assignee extraction. Use explicit authored metadata for any
assignment experiment and keep assumptions about assignment out of the
current Liggare adapter.
