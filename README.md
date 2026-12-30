# diarie

**Read your Markdown roadmap and track dependencies in plain files.**

[![npm version](https://img.shields.io/npm/v/diarie.svg?style=flat)](https://www.npmjs.com/package/diarie)
[![npm downloads](https://img.shields.io/npm/dm/diarie.svg?style=flat)](https://www.npmjs.com/package/diarie)
[![neostandard javascript style](https://img.shields.io/badge/code_style-neostandard-7fffff?style=flat\&labelColor=ff80ff)](https://github.com/neostandard/neostandard)
[![Module type: ESM](https://img.shields.io/badge/module%20type-esm-brightgreen)](https://github.com/voxpelli/badges-cjs-esm)
[![Types in JS](https://img.shields.io/badge/types_in_js-yes-brightgreen)](https://github.com/voxpelli/types-in-js)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/voxpelli/diarie)
![human-directed, AI-built](https://img.shields.io/badge/human--directed-AI--built-6B4FC8?style=flat)

Run `diarie ready` in a project with a Markdown roadmap to see open candidates and
their source locations. Diarie also reads explicit task states and dependencies
from YAML. Edit either in your editor and review it in Git.

> Please [report issues and propose changes on Tangled](https://tangled.org/voxpelli.com/diarie).
> The [GitHub mirror](https://github.com/voxpelli/diarie) runs release automation.
> See [CONTRIBUTING.md](https://github.com/voxpelli/diarie/blob/main/CONTRIBUTING.md).

## Why

Issue trackers want to be the system of record. That means a database, which means a daemon, which
means a sync protocol, which means git hooks — and now leaving is a migration project.

`diarie` inverts that. **Git is the database.** The store is ordinary committed files, so your backlog
diffs, branches, merges, and code-reviews like everything else in the repo, and it survives `diarie`
being uninstalled. The CLI is a _reader_ over files you own.

It is built for repos where agents and humans share a backlog, and where the tracker must not become
the thing you cannot leave.

## Install

Use Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`. Markdown and the extension
contract require Diarie 0.3 or later.

```bash
npm install --save-dev diarie
```

To try an unreleased checkout, run `npm install` in the checkout and use
`node cli.js` in place of `npx diarie`. For example, try
`node cli.js stats --only roadmap --sections` on Diarie’s own roadmaps.
`CONTRIBUTING.md` shows how to test both packages in a separate project.

## Quick start

```sh
npx diarie ready
npx diarie stats --sections
npx diarie validate
npx diarie ready --strict --json
```

Diarie looks for a YAML store or a `ROADMAP.md`, starting in the current directory
and [searching upward](#choosing-the-project-root).
Markdown roadmaps follow relative links to nested `ROADMAP.md` files within the project.
Use `--root` to choose another project. If both exist at the selected root, both are read.
Change that with files and extensions:

| You want                                                  | You write                          |
| --------------------------------------------------------- | ---------------------------------- |
| The YAML store and `ROADMAP.md`, whichever exist          | `diarie ready`                     |
| Something else as well, such as Liggare                   | `diarie ready --extension liggare` |
| Only the YAML store, or only one extension                | `diarie ready --only diarium`      |
| Start with specific Markdown files                        | `diarie ready docs/plan.md`        |
| Only the store and `ROADMAP.md`, whatever the config says | `diarie ready --no-extensions`     |

`stats`, `validate`, `how` and `reconcile` take the same. `--extension` and `--only` can be repeated.

A file you name is a starting point. A package roadmap can link back to
the root and bring in the rest of the repository. To limit a project to
specific files, set [`followLinks: false`](lib/extensions/roadmap/README.md#limit-the-read-to-named-files)
alongside `files` in the roadmap extension settings.

A linked roadmap that is missing, unreadable, or outside the project is not read. The
rest of the answer still is, with a warning and `partial` coverage. `validate` and
`ready --strict` then exit 2.

For example, `diarie ready --filter pending --strict --json` can show an empty
`items` list both when every box is checked and when a linked file is missing.
Check `searched.items` for the number of boxes read before filtering.
Look at the scope and claim in `coverage`. A successful search of just the
root file can miss work in another file. If a link broke, `warnings`
points to the link you can repair. Try all three outcomes with the
two roadmaps in the checkout's `examples/release/` directory.

In a mixed view, `stats` keeps checklist counts separate from
graph status and stale claims, and `total` counts graph tasks. See the [roadmap extension](lib/extensions/roadmap/README.md)
and [Diarium extension](lib/extensions/diarium/README.md) for their contracts.

`ready` presents unchecked boxes as open candidates. Readiness requires a task
graph with explicit states and dependencies. `ready --filter pending` selects
unchecked boxes, and `--filter completed` selects checked boxes. `stats` counts both.
Other status filters match graph rows only. When checklists are present,
`filterProject` and the CLI explain this in a `hint`. A heading like “Postponed”
can explain a choice without declaring any box deferred.

For `ready --blocked` and `stats --stale`, check `graphTaskCount` in JSON.
An absent field means there was no graph. Zero means the graph yielded no
rows. The same distinction applies to `computeReady(project)` and
`computeStats(project)`. Compare `inProgress` in the stale report with
`missingDates` and `malformedDates` before assuming all claims are recent.

A claim is stale once the last update is more than 30 days old. Change
the threshold with `stats --stale --days 7` or `computeStats(project, 7)`.
Both round down to whole days. Zero is valid. An empty `--days`, a negative
or non-finite threshold, or an invalid reference date in the library gives
`EUSAGE`.

`validate` checks the structure Diarie reads. A document with zero checkboxes
succeeds, and `ready` then points to `diarie how`, which shows what was left out. A missing file that you name reports `ENOSOURCE` and exits 1.

Use Markdown headings and subheadings to group checklist items. The text view
groups items by roadmap file and heading path in document order. Each item
keeps its file and line. Terminals supporting OSC 8 get VS Code links. JSON
includes the heading path, links, and issue references on each item.

For a large roadmap, start with `diarie stats --sections`. Each row shows open and
checked counts for one heading path in one file. Follow its source link to the
first open item, or the first checked item if none are open. Check coverage before
drawing conclusions. A section can still have work in prose or in a missing file.
Use `diarie how` to see which parts of your roadmaps the checklist leaves out.

An extension can state tasks, add information or check a project rule.
Tasks come as versioned snapshots of declarations, observations and
relations, with diagnostics and coverage. Only snapshots affect readiness.
`validate` and `lintProject()` run `lintTasks()` on a frozen copy of the
selected tasks, checklists and facts. A project can add a rule on its
own, for example to compare the archive links in two release checks.
Run validation separately even if `ready --strict` succeeds.

See [diarie.dev/extensions.html](https://diarie.dev/extensions.html) for a guide, and the
[extension contract](lib/extensions/CONTRACT.md) for the
discriminated unions, identity rules, and external-package requirements. The
remaining [experiments](lib/extensions/EXPERIMENTS.md) are intentionally not
part of protocol 1.

### Explain the setup to an agent

Run `diarie how` from the project, or pass the same files and flags
you would pass to `ready`. Use `--json` for structured output.
For each extension, look first for omitted or changed input. If a link
broke, follow the citation to the line that needs checking. In JSON, look
for `effect` in `guidance.limitations`.

The report also cites examples of prose and tables outside the checklist.
It reads Markdown and does not query Liggare. The repository example at
`skills/diarie/SKILL.md` uses the report to check the scope, find the source
and verify a requested edit.

Extension authors should provide `how()` with coverage and limitations, and can add a
`displayName`, `description` and `url` for it to show. The
method is optional. From Node.js, use `howProject()` for the same report.

### Add an extension

Extensions are separate packages, so that an ordinary install stays small. The Liggare extension
shows FIXMEs and any TODO or XXX comments the ledger marks due as open candidates.
Other unresolved comments appear as reminders. For example, `TODO [+typescript]`
shows the dependency condition beside the title and source line.

```sh
npm install --save-dev diarie-liggare
diarie ready --extension liggare
```

It needs `liggare-mcp` on PATH and an existing ledger. To always use an extension, name it in
`diarie.config.json` in the project's root. An extension that takes settings has them beside its name:

```json
{ "extensions": ["liggare", ["roadmap", { "files": ["ROADMAP.md", "docs/plan.md"] }]] }
```

That adds to the YAML store and `ROADMAP.md`, and `--extension` adds to it in turn. These files
have to be inside the project. A directory with a `diarie.config.json` is a project, even with
neither a store nor a `ROADMAP.md`.

An extension is named by what follows `diarie-`, or by the scope it is published in.
So `foo` is the package `diarie-foo`, and `@me` is `@me/diarie`. A full package name works too.
Diarie looks in the project, then up to the root of its repository, then beside its own install.

**An extension is code that runs as you.** A clone can bring both a `diarie.config.json` and the
package it names, so the config alone is not enough to run code from a project:

* When Diarie is installed in the project, its config is followed. You run the project's code already.
* Any other Diarie, such as a global one or `npx`, only follows it to extensions installed beside
  Diarie itself. Otherwise it stops with `EUNTRUSTED`.
* An extension that you name in a flag always loads.

With `npm link`, Diarie is not in the project, so name the extensions in flags. `liggare` also starts
the `liggare-mcp` found on your PATH. `--no-extensions` leaves out what the config adds. Try `hello-world` for a
[working example](lib/extensions/hello-world/README.md).

See the [Liggare extension README](packages/diarie-liggare/README.md) for setup and usage.
To write one, start from the [hello-world example](lib/extensions/hello-world/README.md) and
hold it to the contract with `checkExtension()` from `diarie/extensions/testing`.

An extension can bring evidence that an open task is already done. `ready` lists it under
"Worth checking", and as `worthChecking` in JSON. It never changes what is ready.

`diarie reconcile` checks the task graph for completed tasks with unfinished
dependencies or children. This works even without a separate evidence provider.
Add `--extension <name>` to compare the graph with claims about those tasks.
A Markdown checklist alone has no declared graph tasks. Use `ready` to see its
open candidates.

Diarie points to the original task and suggests edits for Diarium rows. It changes
nothing itself. To leave a Diarium task open, answer the claim in the task:

```yaml
answered:
  - 'c2d9e77816 the mistyped key is left'   # the commit or address, then why it is still open
```

Keep earlier answers when adding a new one. Use at least seven hexadecimal digits for a commit.
If the prefix matches several distinct revisions about the same task, Diarie leaves the claims
open and reports the answer under `ambiguous` in JSON. Give enough digits to distinguish them.

An answer settles that claim only, so a later one is raised again. So is the same one after a squash
merge or a rebase, since the commit then has a new name. `reconcile` shows the old answer beside it,
and what to change it to. An issue on GitHub has no such
field, and opening it again counts as the answer. A commit known to be unmerged waits when
it refers to an issue. `--all` shows both kinds. In JSON they are always there, under `settled`
and `unmerged`. When Git cannot tell whether the commit is merged, it shows the claim for
review and reports partial coverage.

By default, `reconcile` reports disagreements and exits 0. With `--strict` it
exits 2 for a disagreement, a missing graph, missing evidence or an incomplete
comparison. When using Git as evidence in CI, fetch the full history.

An extension with tasks that cannot be read stops the run, since the answer would be missing them.
So one that needs the network, named in the config, needs it in every run. Use `--only` to go
without it. When an extension only fails to add its information, the answer stands, with the error
beside it and exit code 1, even with `--strict`. In JSON, `ready` reports these failures in
`contributions` and `reconcile` in `unavailable`. Each includes the extension name, the error and
a code such as `EEXTENSION` or the extension's own `ELIGGARE`.

`how` accepts extensions without a guidance hook. When an information-only extension
provides one but it fails, `how` still shows the other guidance and exits 1. In JSON, the
affected extension has `error` and `code` fields.

### Use the library

```js
import { computeReady, computeStats, filterProject, loadProject, reconcileProject } from 'diarie';

const project = await loadProject({ root: process.cwd() });
const readiness = computeReady(project);
const pending = filterProject(project, 'pending');
const stats = computeStats(project);
const comparison = reconcileProject(project);
const { contributions, coverage, snapshots, validation } = project;
```

This reads the same sources as `diarie ready` in the current directory. For
example, after setting up Liggare, add `extensions: ['liggare']` beside `root`
to match `diarie ready --extension liggare`. Use `only` or `files` to select
sources, or `config: false` for `--no-extensions`.

`filterProject(project, status)` uses the same read and returns the same
object as `diarie ready --filter <status> --json`. Only `tasks` and `items`
are filtered. The `searched` object gives the original counts of `tasks`
and `items`. The selected `status`, source `coverage`, `warnings`, `errors`
and graph `attention` entries explain the answer. Each attention entry names
a task and the reason it needs review. These checks cover the whole read,
even when the problem concerns another status. Contributions do not supply
task state and the filtered command skips them.

Each extension is a name, or an object of your own that
implements the public `ExtensionPlugin` contract from `diarie/extensions`. Write `[extension, settings]`
to give it settings. It can name others in `dependencies`, and is then asked after them.
`contributions` has what each extension added, such as `messages` to display and `reminders` with a
file and line. A source can use its own snapshot in `contribute()`,
so a single read can supply both tasks and reminders. The CLI handles formatting and exit codes.
With a checklist, `computeStats(project).sections` gives the same rows as
`diarie stats --sections --json`, with `source`, `headings`, `open` and `checked`.
An empty checklist has no rows. Without a checklist source, `sections` is absent.

Each extension call has 30 seconds, or the `timeout` option in milliseconds.

`reconcileProject(project)` compares the same tasks and evidence without reading them again.
It returns the arrays from `reconcile --json`, including empty ones. Use the declaration's
`provider`, structured `key` and location `at` to find the original task. Either component
of the key can contain a slash. For a task closed early, each entry in `waitsFor` and
`openChildren` lists the sources of that relation under `via`. They may differ from
the source of either task.

Check `graphTaskCount` to see how many graph rows were read. Zero means an
empty result. If no graph was selected, the field is absent and `messages`
explains why no comparison was possible. `compared` lists the evidence sources
used with the graph. The graph itself can still have a task closed early when
that list is empty. Check `coverage`, `unavailable`, `errors` and `warnings`
before relying on an empty `disagreements` list.

```js
import { parseSnapshot } from 'diarie/extensions'

const snapshot = parseSnapshot({
  protocol: 1,
  provider: 'example',
  scope: process.cwd(),
  facts: [],
  diagnostics: [],
  coverage: [{ scope: process.cwd(), claim: 'all example work', state: 'complete' }],
})
```

### Track dependencies in YAML

```bash
npx diarie init            # creates diarium/  (or --dotted for .diarium/)
```

`init` adds an empty `diarium/tasks/tasks-backlog.yml` with a commented
example. It leaves any existing `ROADMAP.md` in place. Keep your checklist
there and add just the work that needs a graph to the YAML file. For example,
replace the file contents with these two tasks.

```yaml
meta:
  slug: backlog
  title: Main backlog
tasks:
  - id: proj-auth
    title: Add session auth
    status: pending          # pending | in_progress | completed | failed | cancelled | deferred
    type: task               # task | doc | decision | milestone
    priority: high           # critical | high | medium | low | backlog
    labels: [feature]
    acceptance_criteria:
      - a session cookie survives a restart
  - id: proj-login
    title: Login form
    status: pending
    type: task
    priority: medium
    deps: [proj-auth]        # blocked until proj-auth is completed
    acceptance_criteria:
      - a user can sign in through the form
```

The first task should appear in `ready` and the second in `ready --blocked`.
Any open roadmap items stay in a separate list of candidates.

```bash
diarie ready       # what can I start right now?
diarie stats       # counts, plus stale in-progress claims
diarie validate    # the whole store: dangling deps, bad enums, cycles, records, stray files
```

Use `deps` to name prerequisites and `parent` to group child tasks.
A pending task with open child tasks waits for them. The `epic` label
keeps a container out of the ready list even after its children finish.

Note there is **no `blocked` status**. Blocked is _computed_ from the graph, not stored on the row — so
it cannot go stale, and you cannot forget to unset it when the blocker lands.

## Commands

|                    |                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `diarie init`      | Create a `diarium/` store · `[--slug <name>] [--dotted]`                                        |
| `diarie ready`     | List the work that is ready to start · `[--filter <status> \| --blocked] [--strict] [--json]`   |
| `diarie reconcile` | Show where tasks disagree with other evidence, and what to edit · `[--all] [--strict] [--json]` |
| `diarie how`       | Explain what is read, by which extensions, and what they cover · `[--json]`                     |
| `diarie stats`     | Totals and checklist counts · `[--sections] [--stale] [--days <n>] [--json]`                    |
| `diarie validate`  | Check the whole store — tasks, records, stray files · `[--json]`                                |
| `diarie migrate`   | One-way import of a [beads](https://github.com/gastownhall/beads) export                        |

All but the first and the last take [files and extensions](#quick-start).
`--root <dir>` points at a project explicitly; otherwise Diarie first consults
`DIARIUM_ROOT` and then searches upward from the cwd, like `git` does. See
[Choosing the project root](#choosing-the-project-root) for precedence and the `migrate` exception.

## A missing store is an ERROR, not an empty backlog

This is the design decision the tool is built around, and it is why the exit codes are worth reading.

Point most tools at a project that tracks its work elsewhere and they print nothing and exit 0 — which
is indistinguishable from _"you have no work left."_ Those are opposite situations, and conflating
them is how a broken tracker gets reported as a clean sprint.

So:

| exit  | meaning                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **0** | The answer is on stdout. An **empty but present** store is a legitimate answer. A bare `diarie`, or `--help`/`--version`, also exits 0 — with the help on stdout.                                      |
| **1** | Input or operational failure. A machine-readable `code` says how: `ENOSTORE`, `EUSAGE`, `EEXIST`, `ETWOSTORES`, `ELEGACY`, `ELOSSY`, `EPLUGINSTORE`, `ECONFIG`, `EUNTRUSTED`, `ENOSOURCE`, `EREAD`, `EWRITE`, or `EINTERNAL`. |
| **2** | It ran, and the answer is **no**: the store is unsound (`validate` found errors, or `ready --strict` on a store with dropped rows or dropped files).                                                   |

Read the answer on stdout even on exit 2. In text mode, each reader prints
its diagnostics with the answer. In JSON mode, `ready`, `stats` and `reconcile`
also repeat warnings and errors on stderr so a filter such as `jq .ready`
can’t hide them from the terminal. `validate` includes informational
`notices` when present. Notices alone leave the check green.

With `--json`, an operational error is a JSON object on **stdout**.

```console
$ diarie ready --json --root /tmp/not-a-project
{
  "error": "no diarium/ (dotted or not) or ROADMAP.md in /tmp/not-a-project — run `diarie init` there, or point --root somewhere else",
  "code": "ENOSTORE"
}
$ echo $?
1
```

So a script can tell _"this project tracks its work elsewhere"_ from _"this project has no work left"_ —
which is the entire point. Ask for `--json`, and never discard the exit code.

The codes are part of the machine contract:

| code           | meaning                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ENOSTORE`     | The selected project has no readable current Diarium store. A legacy `.diarie/` is named with a migration remedy.   |
| `EUSAGE`       | Invalid command, option, positional, filter, slug, choice of extensions, `migrate` export, or retired `TASKS_ROOT`. |
| `EEXIST`       | `init` or `migrate` would overwrite or create a store on an occupied path.                                          |
| `ETWOSTORES`   | Both `diarium/` and `.diarium/` exist; Diarie refuses to guess.                                                     |
| `ELEGACY`      | `init` or `migrate` refuses to create a second/current store beside legacy `.diarie/`.                              |
| `ELOSSY`       | Migration found live export data it cannot carry and refuses before writing.                                        |
| `EPLUGINSTORE` | Upward discovery landed inside `CLAUDE_PLUGIN_ROOT`; use an explicit project root.                                  |
| `ECONFIG`      | Extension/project configuration, dependency ordering, or extension loading failed.                                  |
| `EUNTRUSTED`   | `diarie.config.json` names an extension that only a project without its own Diarie could supply.                    |
| `ENOSOURCE`    | A file or an extension's data is missing.                                                                           |
| `EINTERNAL`    | Unexpected command failure. A stack trace, when available, goes to stderr. |
| `EWRITE`       | `init` or `migrate` could not write the store. Check the named output and any recovery instructions. |
| `EREAD`        | What an extension reads exists but could not be read.                                                               |

For a YAML syntax error, open the file at the reported line and column.
The line includes the opening `---` of a Markdown record. When the parser
provides a location, `--json` keeps the reason in `errors` and puts the
marked text in [`excerpts`](./lib/extensions/CONTRACT.md#diagnostics-and-coverage).
Long lines show just the area around the error. A tab appears as `→`
in the terminal and stays a tab in the parsed JSON.

A bare `diarie` (or `diarie --help`) is help on stdout with exit 0 — you asked for orientation, so
orientation is the answer in every mode. A **flag standing where a command belongs** is not that:
`diarie --json ready` exits 1 with `EUSAGE`, because the command was given and would otherwise be
silently discarded. `git --short status` refuses for the same reason.

`ready --strict` exits 2 if the store is unsound: the loader rejected a field, a whole **file** went
unread, a row survived but could not be made sense of, an extension covered only part of its input, or
validation found an error, such as a dangling dep or a cycle. A queue that is empty because
everything is claimed is fine. Use it in a hook or CI step that must not
proceed on a store it cannot trust.

Diarie reads `tasks-<slug>.yml` and `tasks-<slug>.yaml` in `tasks/`. A file named
`tasks_backlog.yml` is one keystroke from correct and its rows are missing from
every count. Both readers name it, and `--strict` refuses. Prefix the name with a
dot to keep a file there and have it ignored.

`--strict` refuses on a validation error even when other work is ready, so a cycle in one corner is
not hidden by a healthy one. `diarie validate` reports the same errors, and also lints that do not
affect readiness. Run `validate` in CI; run `ready --strict` where something is about to act on the
answer.

## Migrate a Beads export safely

`diarie migrate <export.jsonl>` is a one-way bootstrap, not a sync. It reads the export, projects
fields and dependency edges into the Diarium schema, reports anything it cannot carry, and writes the
selected `diarium/` or `.diarium/` form. Re-running it against hand-edited work is refused unless
`--force` explicitly permits rewriting the current store.

By default, the migration stops with `ELOSSY` when live data has no place in the store: unknown or
unplaceable fields, rows that look like issues but lack `"_type": "issue"`, a task that depends on
or belongs to a decision, or a second parent. No store is written before that census completes. Fix the export and rerun, or pass `--lossy` to proceed while
printing every dropped field, edge, and row to stdout. The full bd export is archived alongside
the new store; `--lossy` means the migrated projection is incomplete, not that the original data is
discarded.

An export that cannot become a valid store is refused with `EUSAGE`, and `--lossy` does not change
that: invalid JSON (the message names the line), no issue rows at all, two issues with the same id,
decision ids that differ only in letter case, or a result that `diarie validate` would reject, such
as a dependency cycle. An export whose issues are all closed is valid and gives an empty backlog.
Other kinds of row, such as memories, stay in the archive and are counted in the report.

The live graph carries status and priority. The archive keeps Beads ownership,
assignment, creator and creation time. Even for an `in_progress` task, an assignee
alone cannot tell Diarie who claimed it. Review those rows and add `agent`
only where someone has an active claim.

When `--epic` splits tasks over several files, dependencies between those files are written as
`slug/id`. Bullets under `## Acceptance Criteria` become acceptance criteria, wrapped lines included.
Any other text in that section stays in the description.

`--force` only permits overwriting files the migration emits into the one current store. It is not
a destructive mirror: unrelated files already in the store remain, and generated files absent from
the new export are not implicitly deleted. The report lists any task files and
records still read alongside the import. Check that list if you change `--epic`
or `--default-slug`. An earlier copy under a different slug is a separate task.
Before writing, Diarie validates the combined graph and records. If a surviving
task depends on a task the redo would remove, the command refuses and leaves
the previous archive intact.

Migration prepares all outputs under `.diarium-init-lock/` in the project
root. A new store appears in one rename. A redo replaces regular files
one at a time and tries to restore them if a write fails. A directory or
symlink in place of a file stops the redo. Allow space for the new files
and copies of the originals. Keep other writers out during a redo.

A crash can interrupt a redo. If the lock remains, first check whether
another operation is running. Compare the store with any backups under
`.diarium-init-lock/previous/` before clearing the lock and retrying.

`--force` cannot choose between `diarium/` and `.diarium/`
when both exist, cannot write beside legacy `.diarie/`, and cannot turn `--dotted` into a store
conversion: move the directory with `git mv` to change posture. Dropped dependency edges, invalid
labels, coerced priorities, ignored environment variables, and gitignore warnings are reported on
stdout.

Migration intentionally ignores `DIARIUM_ROOT` and `TASKS_ROOT`; target `--root <dir>` or the cwd.
It reports a divergent value rather than silently aiming the write elsewhere.

## The write side is your editor

There is no `diarie add`, no `diarie close`, no `diarie assign`. Claiming a task is:

```yaml
    status: in_progress
    agent: alice
```

Completing it is `status: completed`. That is not an omission — a CRUD layer would make `diarie` the
owner of your data, and the point is that you own it. The files are the API; `git` is the audit log;
`diarie validate` is the integrity gate. Run it after you edit.

## Where the store lives

**diarie tends the diarium.** The store is named `diarium`, and it exists in exactly one of two
forms — your repo's _posture_:

| form        | posture          |                                                                                                 |
| ----------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| `diarium/`  | the webbdiarium  | Findable on a bare `ls`. Every walker and formatter reaches it without flags. **The default.**  |
| `.diarium/` | the reading room | Committed and diffable, one `ls -a` away; skipped by default tool runs. `diarie init --dotted`. |

There is no config key, no environment variable and nothing to read before the store can be found:
**the choice is which directory exists on disk.** It is reversible whenever you like — `git mv
diarium .diarium` and everything keeps working, because the reader accepts both. Exactly two forms,
ever; both at once is a hard error (`ETWOSTORES`) rather than a precedence rule, because a
precedence rule is how the losing store becomes a file nobody reads and everybody keeps editing.

`--root` is a different thing: it says _where the project is_, never what the register inside it is
called.

### Upgrading from 0.2.2

**Filtered JSON has changed.** Replace an array read such as `jq '.[].id'`
with `jq '.tasks[].id'` for graph IDs. Use `.items[]` for checklist items.
Running `ready --filter pending --strict --json` keeps the reason for an
incomplete read on stdout, even if the matching lists are empty.

For an existing YAML store, rename the directory with `git mv .diarie diarium`
or `git mv .diarie .diarium`. Replace `TASKS_ROOT` with `DIARIUM_ROOT` if you
set it. Run `diarie validate --only diarium`, then `diarie ready --only diarium --strict`.
Omit `--only diarium` to include the roadmap and configured extensions too.

Check unknown task keys, unquoted dates and record frontmatter. Use a valid
calendar date for `updated`. Timestamps need a time zone, as in
`"2026-03-01T14:30:00+01:00"`, so two machines agree on the age of a claim.

Check for colons in decision titles too. For example,
the title in `decisions/diarie-dsv.md` in Diarie’s own 0.2.2 store contained
`status: pending`. Quoting the entire title made it valid YAML.

In the library, use `trackerDirIn(root)` from `diarie` to find the store's
`name` and `path`. The `TRACKER_DIR` constant is gone. Replace
`RATCHET_TYPES.has(type)` with `IS_RATCHETING_TYPE[type]` for a valid task type.
A task with a missing or invalid status can have `status === undefined`.

Treat the schema collections as read-only in JavaScript too. Calling
`add`, `delete` or `clear` on `VALID_STATUSES`, `VALID_PRIORITIES` or
`VALID_TYPES` throws. To customise a local list, make a copy with
`new Set(VALID_STATUSES)`. The field lists and ranking tables are frozen.

In TypeScript, `computeReady` returns `GlobalId[]` for blockers and open
children. The same applies to `stale`, `missingDates` and `malformedDates` in
`computeStats`. Index its counts with a `Status`, `Priority` or `TaskType`.
Use the corresponding guard such as `isStatus` to narrow external strings.

## Choosing the project root

Read commands resolve the project root in this order:

1. explicit `--root <dir>`;
2. `DIARIUM_ROOT`;
3. upward search from the current directory.

The search takes the nearest **store** or `diarie.config.json`. A `ROADMAP.md` found on the way does not hide a store above
it, because packages inside a project often have one. If the store's own directory has a
`ROADMAP.md`, that is read too. `diarie how` names a roadmap the search went past.

A git repository is a boundary for roadmaps and configs. If the repository has a `ROADMAP.md` and no store, the
roadmap is used and a store outside the repository is not. A `ROADMAP.md` or config outside the repository is
never used. Without any store, the nearest `ROADMAP.md` wins.

With `--only` or a file, `DIARIUM_ROOT` is only consulted if `diarium` is among what you name. A file
that you name is relative to `--root`, or else to the current directory, and can be outside the project.

An explicit `--root` wins without consulting `TASKS_ROOT`. Otherwise, wherever `DIARIUM_ROOT` is
consulted, `TASKS_ROOT` is a retired spelling and produces `EUSAGE`. If both are present with
different values, Diarie refuses instead of silently reading one of two projects.

An empty `--root ''` is `EUSAGE`. Empty `DIARIUM_ROOT` and `TASKS_ROOT` values are treated as unset,
so they retain discovered-root plugin protection rather than becoming an explicit bypass. The same
non-empty `--root` rule applies to `init` and `migrate` before either command can write.

An explicitly selected root may intentionally be inside `CLAUDE_PLUGIN_ROOT`. Automatic upward
discovery, including `--only diarium` without an explicit root, refuses a plugin's own committed
store with `EPLUGINSTORE`.

`diarie migrate` deliberately does not join this reader precedence: it ignores the environment
because it writes a store. Use `--root` or run it from the intended project directory.
`diarie init` is also bounded: it uses explicit `--root`, then `DIARIUM_ROOT`, then cwd, with no
upward search.

## Types

Four, and they are exclusive (`<store>` below is whichever form you chose):

| type        | lives in                    |                                                                       |
| ----------- | --------------------------- | --------------------------------------------------------------------- |
| `task`      | `<store>/tasks/*.yml`       | A unit of work. **The only type `ready` ever surfaces.**              |
| `milestone` | `<store>/tasks/*.yml`       | A structural marker (`v1.0`). No effort, no assignment.               |
| `decision`  | `<store>/decisions/<id>.md` | An architectural choice and its reasoning. Stays open while in force. |
| `doc`       | `<store>/docs/<id>.md`      | Reference prose.                                                      |

**The type is exclusive; the framing is additive.** `bug`, `feature`, `chore`, `spike` are _labels_ on a
`task` — because "what kind of thing is this" admits one answer, while "how should I think about it"
admits several. An epic is a `task` with children, via `parent:`.

`decision` and `doc` carry prose, so they are markdown files with the schema in frontmatter — and
because the ready-walk only globs `tasks-*.yml`, a decision in force is _structurally_ incapable of
being offered to you as workable.

`diarie validate` checks the whole store. A task row with an unknown key fails
validation. For example, `depps` leaves the task without the intended dependency,
so `ready --strict` exits 2 too. See the [Diarium fields](lib/extensions/diarium/README.md#task-fields).

A record’s frontmatter can carry extra metadata. Diarie checks the required
fields, that the type matches the directory and that the ID matches the filename.
A stray file or misspelled directory produces a warning. Prefix a name with a dot
to have it ignored.

## Library

`diarie` is a library with a bin. Project-level readers compose Markdown, YAML and other extensions while
the published pure functions retain the incoming core task semantics:

```js
import { computeReady, computeStats, howProject, lintProject, loadProject } from 'diarie'

const project = await loadProject({ root: '/path/to/project' })
const { ready, blocked, needsAttention, candidates } = computeReady(project)
const stats = computeStats(project)
const explanation = await howProject({ root: project.root })
const validation = await lintProject({ root: project.root })
```

The Diarium-specific `loadTasks()` and `loadTasksWithWarnings()` exports read a resolved YAML project
root. Shared enums and readiness vocabulary come from `diarie/schema`.

Check `project.validation.errors`, `project.warnings` and `project.coverage`
before acting on the result. `computeReady` partitions the tasks it receives.
A pending task with a missing dependency goes into `needsAttention`. A task
with a bad title can still be in `ready`. A row without a usable ID is reported
and skipped, so it appears in none of the partitions.

## Reading the store honestly

Report what was lost and how that affects the result. A bad priority falls
back to `medium`. An ignored dependency can change which work looks ready.
`ready --strict` still prints the result and exits 2 on these problems.
Use `validate` to check the source, including fields that did not make it
through the reader.

## Similar tools

diarie is one point in a growing space of git-native, plain-text trackers — humans and agents
sharing a backlog that lives in the repo. How it relates to the closest cousins, and why it makes
the choices it does:

* [Backlog.md](https://github.com/MrLesk/Backlog.md) — the nearest neighbour by a wide margin: the
  same "the backlog lives in the repo, shared by humans and agents" thesis, down to the same
  `task` / `doc` / `decision` / `milestone` type model. The difference is what diarie leaves out. A tool this
  central to your work should be simple and stay out of your way, so routine operation is a reader and
  nothing else: no board, no wizard editing your agent files, no MCP server telling your agents how to
  work — no opinion about your workflow, only about your data. And it holds exactly one line there: a malformed
  row is represented and reported (`validate`, the `needsAttention` partition), and a missing store is
  an _error_, not an empty backlog. That is the whole product.
* [beads](https://github.com/gastownhall/beads) — a capable issue tracker framed as memory for a
  coding agent, built on Dolt (a versioned SQL database) with git hooks it installs. diarie is the
  opposite architectural bet: **no Diarie-owned daemon or database, and no git hooks.** Git _is_ the
  database for the backlog, while extensions may read an existing external ledger. There is nothing
  Diarie owns to run or sync, and uninstalling leaves the backlog
  untouched, where a stateful tracker is a migration project to leave. `diarie migrate` imports a beads
  export for anyone crossing over.
* [git-bug](https://github.com/git-bug/git-bug) — a distributed, offline-first bug tracker that embeds
  issues as git _objects_. It shares the "git is the database" idea but resolves it the other way: the
  data lives in git's object store, reached through git-bug's own commands. diarie keeps the store as
  ordinary files in the working tree instead — you open `diarium/tasks/*.yml` in your editor, `cat`
  it, and read it in a normal diff, with no tool required to see your own backlog.
* [todo.txt](https://github.com/todotxt/todo.txt) — the minimal end of the same "your tasks are just a
  text file you own" idea: one line per task, no dependency graph, no types. diarie is a more
  structured point on that spectrum — a dependency graph (so `ready` is computed, never stored stale),
  a few exclusive types, and a missing store that is an _error_, not an empty list — without giving up
  the plain file.

## License

MIT © [Pelle Wessman](https://kodfabrik.se/)
