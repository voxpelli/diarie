# Markdown roadmap source

Diarie discovers `ROADMAP.md` automatically. Select other Markdown sources
with repeatable `--source` flags.

```sh
diarie ready --source ROADMAP.md --source packages/example/ROADMAP.md
```

Markdown sources follow relative links to `ROADMAP.md` files within the project.
Each roadmap contributes its items before Diarie follows its links in document
order. Repeated links and cycles visit each file only once, including when a file
is also selected explicitly. A missing linked roadmap reports both the target
and the file that linked to it.

This extension implements `readSource` from the
[shared extension contract](../../extensions.js). It supplies checklist
items, provenance and validation results. Headings, links and issue
references provide context. Unchecked boxes are open candidates.

You can combine Markdown and due Liggare TODOs in one checklist.

```sh
diarie ready --source ROADMAP.md --source liggare
```

Use headings and subheadings as categories for checklist items. In the text
view, items appear under the roadmap file and heading path. The path is
available as `headings` on each JSON item. Headings provide context and do not
assign status or dependencies.
