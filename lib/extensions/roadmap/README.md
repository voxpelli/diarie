# Markdown roadmap source

Diarie discovers `ROADMAP.md` automatically. Select other Markdown sources
with repeatable `--source` flags.

```sh
diarie ready --source ROADMAP.md --source packages/example/ROADMAP.md
```

This extension implements `readSource` from the
[shared extension contract](../../extensions.js). It supplies checklist
items, provenance and validation results. Headings, links and issue
references provide context. Unchecked boxes are open candidates.

You can combine Markdown and due Liggare TODOs in one checklist.

```sh
diarie ready --source ROADMAP.md --source liggare
```
