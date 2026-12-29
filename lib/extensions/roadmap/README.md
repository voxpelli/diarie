# Markdown roadmap source

Diarie discovers `ROADMAP.md` automatically. Select other Markdown sources
with repeatable `--source` flags.

```sh
diarie ready --source ROADMAP.md --source packages/example/ROADMAP.md
```

Markdown sources follow relative links to `ROADMAP.md` files within the project.
Each roadmap contributes its items before Diarie follows its links in document
order. Repeated links and cycles visit each file only once, including when a file
is also selected explicitly.

A linked roadmap that is missing, unreadable, or outside the project is skipped with a
warning that names the target and the linking line, and coverage becomes `partial`.
Files outside the project are never read through a link. A file selected with `--source`
may be outside the project, but its links are held to the same rule.

This extension implements the protocol-1 `readSnapshot()` contract from
[CONTRACT.md](../CONTRACT.md). It emits checklist observations, provenance and
native diagnostics. Headings, links and issue references provide context.
Unchecked boxes project to open candidates.

You can combine Markdown and due Liggare TODOs in one checklist.

```sh
diarie ready --source ROADMAP.md --source liggare
```

Use headings and subheadings as categories for checklist items. In the text
view, items appear under the roadmap file and heading path. The path is
available as `headings` on each JSON item. Headings provide context and do not
assign status or dependencies.
