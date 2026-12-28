# YAML task graph source

Use `diarie ready --source yaml` to read the YAML task store. Use
`diarie ready --source yaml --source ROADMAP.md` to see graph readiness and
roadmap candidates together.

The YAML extension calls the existing `lintTasks` helper on raw parsed files.
Its lint hook and strict readiness share that path so both retain errors from
rows the loader cannot normalise. The source contract carries graph tasks and
diagnostics. Use `init` or `migrate` to create the YAML store, or edit the store
directly.

In a mixed view, graph status, priorities and stale claims describe YAML
tasks. `stats` includes both sources in the overall total and lists checklist
counts separately. Diarie accepts one graph source per load. Markdown and
Liggare can supply additional checklists, and graph dependencies stay within
the YAML task graph.
