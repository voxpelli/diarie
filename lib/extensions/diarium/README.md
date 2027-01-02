# Diarium task graph

Diarie reads the YAML task store by itself, together with a `ROADMAP.md` beside it.
Use `diarie ready --only diarium` for the store alone.

Diarium is the YAML task graph. It reads exactly one current store form:
`diarium/` or `.diarium/`. If both exist, loading fails with `ETWOSTORES` rather
than choosing a posture. A legacy `.diarie/` is detected only so Diarium can
name the `git mv` to a current form; it is not read as an active store.

The extension owns all YAML and filesystem behavior: root/store discovery,
task-file and record enumeration, YAML/frontmatter parsing, field normalisation,
store-specific errors, warnings for dropped input, and init/migrate writing.
Core modules receive canonical task values and own tracker-neutral identity,
readiness, statistics, and semantic validation.

Diarium parses each task file once per snapshot. Validation checks the same
input that supplied the graph, including fields the loader could not use. A
later read picks up edits. Files can still change between reads of different
files in the same store.

When a file cannot be parsed or a row lacks a usable ID, coverage is partial.
Diarie names each affected file, keeps the readable tasks and reports the
problem through `validate` and `ready --strict`. It also checks decision and
document frontmatter and reports unrecognised store entries.

In `tasks/`, the text between `tasks-` and `.yml` or `.yaml` names the group.
For example, refer to task `build` in `tasks-v1.2.yaml` as `v1.2/build`.
Keep the spelling and case when linking across files. The library function
`slugOf(basename)` returns the group name or an empty string for other files.

Coverage counts matching task files. A complete read of zero matching
files can still skip a misspelling such as `task-main.yml` or a directory
named `taks/`. The warning names the skipped entry. `validate` checks the
files it recognises. `ready --strict` exits 2 because the list may be missing work.

Use `init` or `migrate` to create the YAML store, or edit the store directly.
Both commands create `.yml` files. For a new slug, start with a lowercase ASCII
letter or a digit and use only those characters and hyphens, as in `12-days`.
`init` validates the root, store posture, and slug before writing. `migrate`
refuses unknown/unplaceable live data by default; `--lossy` reports and proceeds.
Before writing, it validates the proposed tasks and records. With `--force`
that includes the files left in place. It names those files in the report
so you can spot an old copy left under a different slug. Review the
[Beads import notes](../../../README.md#migrate-a-beads-export-safely) for
the difference between the live store and its archive.

In a project, `stats.graph.total` counts graph tasks from all selected sources.
`stats.checklist` counts open and checked items separately. Core checks the
combined graph for duplicate identities, missing endpoints and cycles.
Markdown and Liggare supply observations. Their open items remain candidates
without adding dependencies to the graph.

## What applies today?

`diarie how --only diarium` names the task files and gives examples of
decision and document files to read. It also points out entries the store
reader skips. Run `validate` to check the contents.

For decisions, read the body and dated revisions. Validation checks required
frontmatter, including status, and that the ID and type match the file and
directory. A decision can say `pending` long after someone settled it.
A field such as `superseded_by` is extra metadata. Diarie cannot follow it
or detect a missing successor or a cycle there.

A link in a task’s description or acceptance criteria is ordinary prose.
Validation can check a document’s frontmatter when the file exists. It
does not follow the link or detect that the document has gone missing.

## Task fields

A task file groups related rows under one slug. Keep one writer per file.
A bare ID such as `T-1` belongs to that group. A qualified reference such
as `release/T-1` names its group explicitly. The same rule applies to
dependencies and parents.

```yaml
tasks:
  - id: T-1
    title: Publish the release
    status: pending
    type: task
    priority: medium
    labels: [feature]
    deps: [T-2]
    acceptance_criteria:
      - The archive can be installed from the release page.
  - id: T-2
    title: Check the release archive
    status: in_progress
    type: task
    agent: daisy
    updated: "2026-12-30"
    acceptance_criteria:
      - The checksum matches the built artifact.
```

The first task waits for the second. A task also waits for its own
child tasks. A missing or ambiguous parent needs attention. A failed
prerequisite can need attention while another one still blocks the task.
Check both `attention` on blocked rows and `needsAttention` in the result.

Use `description` for the reasoning behind an item. Beads imports can
bring long issue bodies with them. Text length alone does not determine
where to keep a record. In the two stores behind `diarie-frm`, 182 rows
had a median of about 1,500 characters of prose. The largest had 25,963.
Decisions and documents live in their own Markdown files under
`decisions/` and `docs/`. A milestone can be a task-file row.

Each task row needs `id`, `title`, `status` and `type`. Optional keys are
`priority`, `labels`, `parent`, `deps`, `acceptance_criteria`, `agent`,
`updated`, `answered` and `description`.

For `updated`, quote a calendar date such as `"2024-02-29"` (midnight UTC)
or an ISO timestamp with `Z` or an explicit offset. Validation and staleness
use the same check. Beads import checks the full `updated_at` value before
keeping its calendar date. An invalid timestamp requires `--lossy` to omit it.

An in-progress task can have an `agent` without an `updated` date.
`stats --stale` lists those undated tasks separately in `missingDates`,
even when no dated task is stale. An invalid date string goes in
`malformedDates`. Neither list includes pending tasks.

An unknown key is ignored when computing readiness. The row stays visible.
`validate` and `ready --strict` both report the key and exit 2. A typo such as
`depps` can otherwise make blocked work look ready. The standalone
`loadTasksWithWarnings()` reader reports the omission as a warning.
This check applies to task rows. Labels remain open vocabulary and record
frontmatter can carry extra metadata.

Only the exact label `epic` keeps a task out of the ready list after its
children finish. For example, `labels: [Epic]` can mean a project category
or a typo. `validate` and `lintTaskFiles()` warn about case, surrounding spaces
and the plural `epics`. The warning leaves the label and readiness unchanged.
Use `labels: [epic]` for a container.
