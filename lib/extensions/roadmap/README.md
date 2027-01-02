# Markdown roadmaps

Diarie discovers `ROADMAP.md` automatically. A symlink can point to another
file in the project. If the file lives outside the project, name it explicitly
on the command line or in the library’s `files` option.

```sh
diarie ready ROADMAP.md packages/example/ROADMAP.md
```

To always read them, use the setting `files` in `diarie.config.json`. It replaces the default, so
include `ROADMAP.md` if you want it. The files must exist, inside the project.

```json
{ "extensions": [["roadmap", { "files": ["ROADMAP.md", "docs/plan.md"] }]] }
```

Diarie follows relative links to `ROADMAP.md` files within the project.
Each roadmap contributes its items before it follows its links in document
order. Repeated links and cycles visit each file only once, including when a file
is also selected explicitly. When several symlinks point to one file, the
first path is shown in source locations. Relative links and mentions resolve
from the directory containing the real file, regardless of link order.

A path in backticks such as `pkg/ROADMAP.md` does not select another file.
When it resolves to an existing roadmap inside the project, `diarie how` cites
the mention unless another path already selected that file. Resolution is relative
to the file containing the mention. Only the file metadata is checked. To include it,
link it or name both files explicitly. Diarie does not search the directory tree.

A package table might list several roadmaps and a `MAINTENANCE.md`.
When cells in the same column each contain a single link, `how` points
out other local `.md` files listed alongside a `ROADMAP.md`. It checks
only file metadata and cites the row. The checklist and coverage stay
the same. To include a file, name it alongside the root roadmap.

```sh
diarie stats ROADMAP.md packages/example/MAINTENANCE.md
```

A linked roadmap that is missing, unreadable, or outside the project is skipped with a
warning that names the target and the linking line, and coverage becomes `partial`.
Files outside the project are never read through a link. A file named on the command line
may be outside the project, but its links are held to the same rule.

This extension implements the protocol-1 `readSnapshot()` contract from
[CONTRACT.md](../CONTRACT.md). It emits checklist observations, provenance and
native diagnostics. Headings, links and issue references provide context.
Unchecked boxes project to open candidates.

You can combine Markdown with the FIXMEs and due TODOs in your code in one checklist.

```sh
diarie ready --extension liggare
```

Use headings and subheadings as categories for checklist items. In the text
view, items appear under the roadmap file and heading path. The path is
available as `headings` on each JSON item. Headings provide context and do not
assign status or dependencies. A heading inside a list item, blockquote or
footnote applies only within that item, quote or footnote.

## What does `[~]` mean?

[GitHub Flavored Markdown](https://github.github.com/gfm/#task-list-items-extension-)
defines two checkbox states. At the start of the first paragraph of a
list item, `[ ]` is unchecked and `[x]` or `[X]` is checked. The space inside
can be another whitespace character. For portability, use ordinary spaces
inside an empty box and before the title. GitHub and [Tangled's web
renderer][tangled] both display `[~]` as text. Tangled renders the usual
boxes as disabled inputs. A tab works in GitHub and Diarie but misses
the Tangled plugin. A nonbreaking space works on GitHub and Tangled
but misses Diarie.

[tangled]: https://tangled.org/tangled.org/core/blob/ecd3fb6347204ac0877ee3e128e63a0600aad2d6/web/src/lib/markup/markdown.ts#L85-L107

### Set your own labels

Diarie labels `- [~] Document the editor` **in progress** by default.
The item stays outside the open and checked counts. The label alone
doesn’t establish who owns the work or when it was last active.

This example in `diarie.config.json` uses the
[GitLab task list](https://docs.gitlab.com/user/markdown/#task-lists)
meaning of `[~]` and adds a label for `[!]`.

```json
{
  "extensions": [
    ["roadmap", {
      "markerLabels": {
        "[~]": "inapplicable",
        "[!]": "blocked"
      }
    }]
  ]
}
```

`diarie stats` and `diarie ready` show up to four groups of marks outside
the count. In JSON, look for the Markdown entry’s `note` in `coverage`.
Run `diarie how` with the same selection to see the locations, the defaults
and any labels you configured. Check the project's own legend. Diarie cites
examples without trying to interpret prose. Use `"[~]": false` to disable
the default. Diarie does not guess from a remote.

Keys are one symbol or letter in brackets, case sensitive.
GFM checkboxes are reserved. Each label applies across the selected files
and their linked roadmaps. Naming files on the command line replaces the
settings, including labels.

Labels apply to ordinary list entries with a literal marker and a title.
Tables, quotes, footnotes and markers inside code spans get no label.
A table can have 24 cells marked `[ ]` while every list item is checked.
Only GFM checkboxes count here. Labels leave the checklist, readiness,
dependencies and filters unchanged.

In the library, the Markdown snapshot keeps labeled entries in
`metadata.markedItems` when present. Each has `file`, `line`, `title`,
`marker`, `label` and `origin` (`default` or `configured`). The title uses
the first paragraph. Follow the source location for the full context.

## Reading the original

Checklists in quotes and footnotes count too. Diarie shows `[quoted]` or
`[footnote]` beside those items and keeps the marker in `annotation` in JSON.
For example, the following plan has two checked boxes. Only one records
a result outside a quotation.

```md
## Mac

> ### Previous release
>
> - [x] Check the archive

- [x] Check the signature
```

Look at the original before treating a quoted result as current. A project
can require a plain checkbox for its own release checks.

Checkbox titles use the first paragraph. Hard line breaks separate words.
HTML comments stay out of titles and heading names. Writing a comment
inside backticks keeps it visible as code.

If a title ends halfway through a command, run `diarie how`. A continuation
line starting with `<dir>` can open an HTML block, even between backticks.
GitHub Flavored Markdown then treats the rest of the block as HTML, including
any nested checkboxes. Move the line break before `--after` so that
`--after <dir>` stays together. Read the file again to check the result.

## Limit the read to named files

A package can link back to the root roadmap for context. If you want to
review just that package, use this setting in the project's `diarie.config.json`.

```json
{ "extensions": [["roadmap", { "files": ["app/ROADMAP.md"], "followLinks": false }]] }
```

Run `diarie how --only roadmap` to check the scope. The same selection works
in the library without a config file.

```js
import { loadProject } from 'diarie';

const project = await loadProject({
  only: [['roadmap', { files: ['app/ROADMAP.md'], followLinks: false }]],
});
```

Every named file is required. Links remain in the result for navigation.
Complete coverage here applies only to the selected files. Diarie does not
check the targets of their links. A positional file on the command line
replaces these settings and follows links again.

## Finding work across files

`diarie stats --sections` counts boxes by file and full heading path in first-seen
order. Repeating the same path in a file adds to that category. Boxes above the
first heading have an empty path. A box under a subheading counts there once,
without adding to every ancestor.

Follow a row to the first open box there, or to the first box when all are checked.
A heading with no boxes has no row. Counts cover only the items read. Inspect
coverage for missing linked files and `diarie how` for context such as release
conditions written in prose. Use `--stale` separately for in-progress graph tasks.
