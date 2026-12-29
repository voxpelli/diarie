# Diarium task graph source

Use `diarie ready --source diarium` to read the YAML task store. Use
`diarie ready --source diarium --source ROADMAP.md` to see graph readiness and
roadmap candidates together.

Diarium is the YAML task-graph source. It reads exactly one current store form:
`diarium/` or `.diarium/`. If both exist, loading fails with `ETWOSTORES` rather
than choosing a posture. A legacy `.diarie/` is detected only so Diarium can
name the `git mv` to a current form; it is not read as an active store.

The extension owns all YAML and filesystem behavior: root/store discovery,
task-file and record enumeration, YAML/frontmatter parsing, field normalisation,
store-specific errors, warnings for dropped input, and init/migrate writing.
Core modules receive canonical task values and own source-neutral identity,
readiness, statistics, and semantic validation.

The Diarium snapshot reads the whole store: task files, decision/doc
frontmatter, ignored task-file shapes, and unrecognized store entries. It shares
the loader's dropped-input reporting with strict readiness, so malformed or
unread content cannot disappear from the combined result. Protocol 1 carries
task declarations, scheduling relations, warnings, file counts, coverage, and
validation diagnostics.

Use `init` or `migrate` to create the YAML store, or edit the store directly.
`init` validates the root, store posture, and slug before writing. `migrate`
refuses unknown/unplaceable live data by default; `--lossy` reports and proceeds.
It also refuses an export that would not pass `validate`, before writing anything,
and `--force` explicitly permits replacing an existing store.

In a mixed view, graph status, priorities and stale claims describe YAML
tasks. `stats` includes both projections in the overall total and lists
checklist counts separately. Graph-capable sources can contribute declarations,
but Diarium resolves conflicts and preserves shared scheduling semantics only
after the combined identity, endpoint, and cycle checks. Markdown and Liggare
add observations. Their checkboxes remain candidates; they do not acquire YAML
IDs or become dependency edges without authored references.
