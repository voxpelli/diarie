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

Use Node.js `^24.15.0 || >=26.0.0`. Markdown and the extension
contract require Diarie 0.3 or later.

```bash
npm install --save-dev diarie
```

To try an unreleased checkout, run `npm install` in the checkout and use
`node cli.js` in place of `npx diarie`. For example, try
`node cli.js stats --only roadmap --sections` on Diarie’s own roadmaps.
`CONTRIBUTING.md` shows how to test both packages in a separate project.

## Quick start

In a project with a `ROADMAP.md`, run these from the root.

```sh
npx diarie ready
npx diarie how
npx diarie stats --sections
```

For example, the two roadmaps in this checkout’s `examples/release/` each
say “Check the archive”. Which check needs a result?

```console
$ node cli.js ready --root examples/release --only roadmap
Open candidates (1)

package/ROADMAP.md — Release / Mac
  [ ] Check the archive — package/ROADMAP.md:5
```

Open that file. Line 7 says what to record. Run `how` with the same options
to find instructions in both files. After an edit, run `validate` to check
the sources and any project rules. Compare the builds before tagging.
A checked box alone can’t tell you which build passed.

[Choose sources](#choose-sources) · [Commands](#commands) · [Exit codes](#exit-codes) ·
[Library](#library) · [Extensions](#add-an-extension) · [YAML](#track-dependencies-in-yaml) ·
[Upgrade](#upgrading-from-022)

## Choose sources

If the plan lives in `TODO.md`, try `diarie how TODO.md` followed by
`diarie stats --sections TODO.md`. A heading in `README.md` works too.
Name the file and use the heading path to distinguish the plan from
other checklists. File arguments select the whole document.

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

`--only` keeps configured settings for the extensions you select.
It excludes `--extension`, `--no-extensions` and file arguments. Naming
a file skips the configured extensions and defaults. You can still add
extensions to a file selection with `--extension`.

A file you name is a starting point. A package roadmap can link back to
the root and bring in the rest of the repository. To limit a project to
specific files, set [`followLinks: false`](lib/extensions/roadmap/README.md#limit-the-read-to-named-files)
alongside `files` in the roadmap extension settings.

Save roadmaps, YAML, Markdown records and `diarie.config.json` as UTF-8.
A leading UTF-8 byte order mark is accepted. Invalid byte sequences and NUL
characters are read errors. A selected roadmap that cannot be decoded stops the
command with `EREAD`.

A linked roadmap that is missing, unreadable, or outside the project is not read. The
rest of the answer still is, with a warning and `partial` coverage. `validate` and
`ready --strict` then exit 2.

For example, `diarie ready --filter pending --strict --json` can show an empty
`items` list both when every box is checked and when a linked file is missing.
Check `searched.items` for the number of boxes read before filtering.
Read [`coverage`](lib/extensions/CONTRACT.md#diagnostics-and-coverage) to
see where Diarie looked. A complete read of the root file alone says nothing
about work in another file. If a link broke, `warnings` points to the line
you can repair. Try all three outcomes in the checkout's `examples/release/` directory.

## Read the results

`diarie stats --json` and `computeStats(project)` report each source kind
separately. Read `checklist.open`, `checklist.checked` and `checklist.total`
for checkboxes. Read `graph.total`, `graph.byStatus` and `graph.ready` for
graph tasks. An absent group means no source reported that kind. A total
of zero means one did and returned no rows. Check coverage in either case.
See the [roadmap extension](lib/extensions/roadmap/README.md)
and [Diarium extension](lib/extensions/diarium/README.md) for what they count.

`ready` presents unchecked boxes as open candidates. Readiness requires a task
graph with explicit states and dependencies. `ready --filter pending` selects
unchecked boxes, and `--filter completed` selects checked boxes. `stats` counts both.
Other status filters match graph rows only. When checklists are present,
`filterProject` and the CLI explain this in a `hint`. A heading like “Postponed”
can explain a choice without declaring any box deferred.

Use `.items[]` for the checkboxes in both `ready --json` and
`ready --filter pending --json`. In the library, `computeReady(project).items`
and `filterProject(project, 'pending').items` give the same open boxes.
Graph tasks differ. The `ready` list contains work that can start. The
filtered `tasks` list includes pending tasks with unresolved dependencies too.
Without a checklist source, the unfiltered result omits `items`.

Use `ready --blocked` to see which tasks are waiting and why. A task
can be waiting on one prerequisite and need attention for another.
Look for `attention` on blocked rows as well as `needsAttention`.

For `ready --blocked` and `stats --stale`, check `graphTaskCount` in JSON.
An absent field means there was no graph. Zero means the graph yielded no
rows. The same distinction applies to `computeReady(project).graphTaskCount`
and `computeStats(project).graph?.total`.

`stats --stale` checks every `in_progress` task, even without an assignee.
When [someone claims a task](#the-write-side-is-your-editor), keep its
`updated` date current. Check `missingDates` and `malformedDates` for tasks
whose age Diarie cannot tell. An in-progress task is stale when its last
update was more than 30 days ago. Change the threshold with `stats --stale --days 7` or `computeStats(project, 7)`.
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
Diarie labels `[~]` **in progress** by default and shows these items separately
from the checkbox count. Projects can [set their own labels](./lib/extensions/roadmap/README.md#set-your-own-labels).

## Explain the setup to an agent

Run `diarie how` from the project, or pass the same files and flags
you would pass to `ready`. Use `--json` for structured output.
For each extension, look first for omitted or changed input. If a link
broke, follow the citation to the line that needs checking. In JSON, look
for `effect` in `guidance.limitations`.

Use `diarie how --coverage --json` or `howProject({ coverage: true })` to read
the selected task sources and add their current `coverage` to each source entry.
This may contact remote services. It skips contributor and validation hooks.
Check the top-level `warnings` and `errors` too. A source can read every
row and still drop an invalid dependency. When a source supplies an excerpt
for a reported problem, `excerpts` points to the affected text.
A partial read still returns guidance. An unreadable source stops the command.
Use `ready --strict` to fail a check on incomplete coverage.

By default, the report cites examples of prose and tables outside the checklist.
It reads Markdown and does not query Liggare. The repository example at
`skills/diarie/SKILL.md` uses the report to check the scope, find the source
and verify a requested edit.

Extension authors should provide `how()` with coverage and limitations, and can add a
`displayName`, `description` and `url` for it to show. The
method is optional. From Node.js, use `howProject()` for the same report.

## Add an extension

Diarie includes the roadmap, Diarium and hello-world extensions.
Other extensions install separately. The Liggare extension
shows FIXMEs and any TODO or XXX comments the ledger marks due as open candidates.
Other unresolved comments appear as reminders. For example, `TODO [+typescript]`
shows the dependency condition beside the title and source line.

Until the first npm release of `diarie-liggare`, the
[local package preview](https://github.com/voxpelli/diarie/blob/main/CONTRIBUTING.md#try-the-packages-before-release)
installs both packages from a checkout. Once published, the extension installs with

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
* A Diarie installed outside the project only follows it to extensions installed beside
  Diarie itself. Otherwise it stops with `EUNTRUSTED`.
* Naming an extension in a flag allows Diarie to load it from the project.

With `npm link`, Diarie is not in the project, so name the extensions in flags. `liggare` also starts
the `liggare-mcp` found on your PATH. `--no-extensions` leaves out what the config adds. Try `hello-world` for a
[working example](lib/extensions/hello-world/README.md).

See the [Liggare extension README](packages/diarie-liggare/README.md) for setup and usage.
To write one, start from hello-world and test it with `checkExtension()`
from `diarie/extensions/testing`.

An extension can state tasks, add information or check a project rule.
Tasks come as versioned snapshots of declarations, observations and
relations, with diagnostics and coverage. Only snapshots affect readiness.
`validate` and `lintProject()` run each extension’s `lintTasks()` hook on a frozen copy of the
selected tasks, checklists and facts. A project can add a rule on its
own, for example to compare the archive links in two release checks.
Run validation separately even if `ready --strict` succeeds.

See [diarie.dev/extensions.html](https://diarie.dev/extensions.html) for a guide, and the
[extension contract](lib/extensions/CONTRACT.md) for the
discriminated unions, identity rules, and external-package requirements. The
remaining [experiments](lib/extensions/EXPERIMENTS.md) are intentionally not
part of protocol 1.

When a task source fails, the read stops. To work offline, use `--only`
to select local sources. If a contribution fails, Diarie keeps the answer
and reports the error with exit code 1, even with `--strict`. In JSON,
`ready` reports these failures in
`contributions` and `reconcile` in `unavailable`. Each includes the extension name, the error and
a code such as `EEXTENSION` or the extension's own `ELIGGARE`.

`how` accepts extensions without a guidance hook. When a contribution or rule has
no task source of its own and its guidance fails, `how` still shows the other guidance and exits 1. In JSON, the
affected extension has `error` and `code` fields.

### Check evidence against the graph

A commit can say it finished a task that is still open. Diarie flags an unanswered
[completion claim](lib/extensions/CONTRACT.md#evidence) under “Worth checking”
in `ready` and as `worthChecking` in JSON. The task keeps its status and readiness.

`diarie reconcile` checks the task graph for completed tasks with unfinished
dependencies or children. This works even without a separate evidence provider.
Add `--extension <name>` to compare the graph with completion claims.
A Markdown checklist alone has no declared graph tasks. Use `ready` to see its
open candidates.

Diarie points to the original task and suggests edits for Diarium rows. It changes
nothing itself. To keep a Diarium task open, record what the commit left undone.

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

## Library

```js
import {
  computeReady, computeStats, filterProject, howProject,
  lintProject, loadProject, reconcileProject,
} from 'diarie';

const options = { root: process.cwd() };
const project = await loadProject(options);
const { ready, blocked, needsAttention, items } = computeReady(project);
const pending = filterProject(project, 'pending');
const stats = computeStats(project);
const comparison = reconcileProject(project);

// These operations each read the project afresh.
const explanation = await howProject(options);
const validation = await lintProject(options);
```

This example sets the current directory as the project root, like
`diarie ready --root .`. Omit `root` for automatic discovery.
After setting up Liggare, add `extensions: ['liggare']` to `options`
for `--extension liggare`. Use `only` or `files` to select sources, or
`config: false` for `--no-extensions`.

Use `lintProject(options)` to check a project. With Markdown alone,
`project.tasks` is empty even when an extension finds a problem in a
checklist. To check parsed task files in memory, use
`lintTaskFiles([{ name: 'release', tasks: rows }])`. Here `name` is the
file slug and `rows` contains the original task mappings. Include all the
files together so their references can resolve.

The Diarium-specific `loadTasks()` and `loadTasksWithWarnings()` exports read a resolved YAML project
root. Shared enums and readiness vocabulary come from `diarie/schema`.

Check `project.validation.errors`, `project.warnings` and `project.coverage`
before acting on the result. `computeReady` partitions the tasks it receives.
A pending task with a missing dependency goes into `needsAttention`. A task
with a bad title can still be in `ready`. A row without a usable ID is reported
and skipped, so it appears in none of the partitions.

The read also returns `project.snapshots` and `project.contributions`.
Check each contribution for an error. Readiness can still be computed
if an evidence provider failed.

`filterProject(project, status)` uses the same read and returns the same
object as `diarie ready --filter <status> --json`. Only `tasks` and `items`
are filtered. The `searched` object gives the original counts of `tasks`
and `items`. The selected `status`, source `coverage`, `warnings`, `errors`
and graph `attention` entries explain the answer. Each attention entry names
a task and the reason it needs review. These checks cover the whole read,
even when the problem concerns another status. Contributions do not supply
task state and the filtered command skips them.

### Use extensions from JavaScript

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

## Track dependencies in YAML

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
| `diarie how`       | Explain what is read, by which extensions, and what they cover · `[--coverage] [--json]`        |
| `diarie diff`      | Compare two project directories · `<base> [head]`                                               |
| `diarie stats`     | Totals and checklist counts · `[--sections \| --stale] [--days <n>] [--json]`                   |
| `diarie validate`  | Check selected sources, graph integrity and project rules · `[--json]`                          |
| `diarie migrate`   | One-way import of a [beads](https://github.com/gastownhall/beads) export                        |

Read commands other than `diff` take [files and extensions](#choose-sources).
Use `--root <dir>` to [choose the project root](#choosing-the-project-root)
explicitly. `init` and `migrate` never search upward.

### Compare plans

Give `diarie diff` a directory containing an earlier copy of the project.
It compares that copy with the current directory, including uncommitted
changes on disk. Pass a second directory to compare two other copies.

```sh
diarie diff ../base
diarie diff ../base --summary
diarie diff ../base --details
diarie diff ../base --markdown > changes.md
diarie diff ../base --html > changes.html
diarie diff ../base ../head --json
```

Start with `--summary` for counts by outcome or `--details` for changed
fields and sources. The standalone HTML report lets you expand individual
changes. Markdown uses native headings and lists so you can read the
report as plain text or navigate by heading in an editor.

Both directories use the same built-in Diarium and linked roadmap readers
with project configuration disabled. If either read is incomplete, `diff`
explains why it withheld the comparison and exits with status 1.

For agents, `--json` returns `version: 1` and `sources`. On success,
`summary` counts tasks by outcome, roadmap edits and linked paths.
Each entry in `tasks` has an `id`, an `outcome` and the available `before`
and `after` records. For example, to find what became ready and why, run

```sh
diarie diff ../base --json | jq '.tasks[] | select(.outcome == "becameReady") | {id, causes}'
```

`causes` identifies dependencies or child tasks that explain a change in
readiness. An empty list gives no credit for completion. `helpedUnblock`
lists the newly ready tasks that a completion helped unblock. Edits to
checklist items appear in `roadmap`. Items entering or leaving the comparison
through a link appear separately in `linkedPaths`. On a failed read, check
`code` and `problems`. The response omits counts and changes.

## Exit codes

An empty checklist and a missing project require different decisions.
For scripts, ask for `--json` and keep the exit status.

| Exit  | Meaning                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------- |
| **0** | The command succeeded. The selected sources can be empty. Check coverage and warnings before acting. |
| **1** | An input, configuration or operational failure. An extension can fail alongside a usable answer.     |
| **2** | Validation failed or was incomplete, or a strict readiness or reconciliation check failed.           |

Read the answer on stdout even on exit 2. In text mode, each reader prints
its diagnostics with the answer. In JSON mode, `how --coverage`, `ready`, `stats`, `validate` and `reconcile`
also repeat warnings and errors on stderr so a filter such as `jq .ready`
can’t hide them from the terminal. `validate` includes informational
`notices` when present. Notices alone leave the check green.

With `--json`, an operational error is a JSON object on **stdout**.

```console
$ diarie ready --json --root /tmp/not-a-project
{
  "error": "no ROADMAP.md or diarium/ (dotted or not) in /tmp/not-a-project — name your Markdown file, e.g. `diarie how TODO.md`, or select another project with --root",
  "code": "ENOSTORE"
}
$ echo $?
1
```

### Error codes

| code           | meaning                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ENOSTORE`     | No task source was found, or a required Diarium store is absent. A legacy `.diarie/` prompts a migration hint.      |
| `EUSAGE`       | Invalid command, option, positional, filter, slug, choice of extensions, `migrate` export, or retired `TASKS_ROOT`. |
| `EEXIST`       | `init` or `migrate` would overwrite or create a store on an occupied path.                                          |
| `ETWOSTORES`   | Both `diarium/` and `.diarium/` exist; Diarie refuses to guess.                                                     |
| `ELEGACY`      | `init` or `migrate` refuses to create a second/current store beside legacy `.diarie/`.                              |
| `ELOSSY`       | Migration found live export data it cannot carry and refuses before writing.                                        |
| `EPLUGINSTORE` | Upward discovery landed inside `CLAUDE_PLUGIN_ROOT`; use an explicit project root.                                  |
| `ECONFIG`      | Extension/project configuration, dependency ordering, or extension loading failed.                                  |
| `EUNTRUSTED`   | `diarie.config.json` names an extension that only a project without its own Diarie could supply.                    |
| `ENOSOURCE`    | A file or an extension's data is missing.                                                                           |
| `EINTERNAL`    | Unexpected command failure. A stack trace, when available, goes to stderr.                                          |
| `EWRITE`       | `init` or `migrate` could not write the store. Check the named output and any recovery instructions.                |
| `EREAD`        | What an extension reads exists but could not be read.                                                               |

For a YAML syntax error, open the file at the reported line and column.
The line includes the opening `---` of a Markdown record. When the parser
provides a location, `--json` keeps the reason in `errors` and puts the
marked text in [`excerpts`](./lib/extensions/CONTRACT.md#diagnostics-and-coverage).
Long lines show just the area around the error. A tab appears as `→`
in the terminal and stays a tab in the parsed JSON.

Run `diarie`, `diarie --help` or `diarie --version` for help or version
information on stdout and exit 0. Put flags after the command. For
example, `diarie --json ready` exits 1 with `EUSAGE`.

### Which check should run in CI?

* Use `validate` after edits. It checks the sources, the combined graph
  and project rules. A failed rule can leave readiness unchanged.
* Use `ready --strict --json` before acting on the queue. It exits 2 on
  missing or changed input reported by the reader, incomplete task
  coverage, graph errors or work needing attention. A cycle elsewhere
  can fail the check even when some tasks are ready. A queue can also be
  empty simply because all the work is claimed.
* Use `reconcile --strict` to check [disagreements and evidence](#check-evidence-against-the-graph).
  A failed contribution exits 1 even in strict mode.

A bad priority falls back to `medium`. An ignored dependency can change
which work looks ready. Strict readiness still prints the result on exit 2.
Use `validate` to check the original fields, including those the reader skipped.

Diarie reads `tasks-<slug>.yml` and `tasks-<slug>.yaml` in `tasks/`. A file named
`tasks_backlog.yml` is one keystroke from correct and its rows are missing from
every count. Both readers name it, and `--strict` refuses. Prefix the name with a
dot to keep a file there and have it ignored.

## Migrate a Beads export safely

`diarie migrate <export.jsonl>` is a one-way bootstrap, not a sync. It reads the export, projects
fields and dependency edges into the Diarium schema, reports anything it cannot carry, and writes the
selected `diarium/` or `.diarium/` form. Re-running it against hand-edited work is refused unless
`--force` explicitly permits rewriting the current store.

By default, the migration stops with `ELOSSY` when live data has no place in the store: unknown or
unplaceable fields, rows that look like issues but lack `"_type": "issue"`, a task that depends on
or belongs to a decision, a second parent, or a blocker or parent whose target is missing or
malformed. Malformed labels also require consent. When a list mixes strings with
other values, `--lossy` keeps the strings, including `epic`, which affects readiness.
No store is written before that census completes. Fix the export and rerun, or
pass `--lossy` to proceed while
printing every dropped field, edge, and row to stdout. The full bd export is archived alongside
the new store; `--lossy` means the migrated projection is incomplete, not that the original data is
discarded.

An exported, closed blocker counts as satisfied. If the blocker is absent from the export,
its state is unknown. Export the missing issue before migrating. With `--lossy`, the edge
is dropped and the task may appear ready. Even `ready --strict` can only check the graph
that was written. `--force` alone never permits this loss.

For a durable record, add `--report migration.json`. Diarie creates a new file
in the project root on success. Use `migration-<label>.json` for repeat imports
with a label made of ASCII letters, digits, underscores or hyphens. Even `--force`
refuses to replace a report. Review IDs and field names before sharing it.

Report version 1 records the archive path and SHA-256 digest, counts of live
and closed issues, unknown and malformed fields by issue ID, unidentified line
numbers, and omitted relationships. Each entry in `omittedEdges` gives the
source ID, target ID and type when known, a reason and `requiresLossy`.
`acceptedLoss` means the import needed `--lossy`. A closed blocker, for example,
appears in the report without requiring that flag. The report also identifies
defaulted priorities and malformed labels. Compare `archive.sha256` with the
archive bytes before relying on an old report. It describes the import at
that time and has no effect on subsequent readiness checks.

An export that cannot become a valid store is refused with `EUSAGE`, and `--lossy` does not change
that: invalid JSON (the message names the line), no issue rows at all, a live issue sharing its id with another issue,
decision ids that differ only in letter case, or a result that `diarie validate` would reject, such
as a dependency cycle. An export whose issues are all closed is valid and gives an empty backlog.
Other kinds of row, such as memories, stay in the archive and are counted in the report.

The live graph carries status and priority. The archive keeps Beads ownership,
assignment, creator and creation time. Even for an `in_progress` task, an assignee
alone cannot tell Diarie who claimed it. Review those rows and add `agent`
only where someone has an active claim.

When `--epic` splits tasks over several files, dependencies between those files are written as
`slug/id`. Each top-level list item under `## Acceptance Criteria` becomes one criterion,
including its wrapped lines, nested lists and code examples. Headings and bullets inside
code fences stay literal. Other text in the section stays in the description.
For older exports with literal `\n` separators, migration restores line breaks
around fences. An escaped opening line means the whole block uses escaped
line breaks. Use real line breaks for code examples that mix both meanings.

Migration checks proposed decision files against the same text rules as
`validate`. A NUL character or unpaired surrogate in the Markdown body
stops the import with `EUSAGE`, even with `--force --lossy`.

`--force` only permits overwriting files the migration emits into the one current store. It is not
a destructive mirror: unrelated files already in the store remain, and generated files absent from
the new export are not implicitly deleted. The report lists any task files and
records still read alongside the import. Check that list if you change `--epic`
or `--default-slug`. An earlier copy under a different slug is a separate task.
Before writing, Diarie validates the combined graph and records. If a surviving
task depends on a task the redo would remove, the command refuses and leaves
the previous archive intact.

Migration prepares all outputs under `.diarium-init-lock/` in the project
root. A new store appears in one rename. A redo takes the lock before reading
the files it will keep and holds it through validation and writing. It replaces regular files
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

Migration checks Git ignore rules at the destination, even when invoked by a hook in
another repository. A failed check inside a checkout stops the import with `EREAD`.
You can also migrate into a directory outside Git.

Migration intentionally ignores `DIARIUM_ROOT` and `TASKS_ROOT`; target `--root <dir>` or the cwd.
It reports a divergent value rather than silently aiming the write elsewhere.

## The write side is your editor

To claim a [Diarium task](lib/extensions/diarium/README.md#task-fields),
mark it in progress and say who is working on it. For example, Alice can
make this edit on the day she starts.

```yaml
    status: in_progress
    agent: alice
    updated: "2026-03-01"
```

To finish the task, set `status: completed`. Run `diarie validate` after
editing. The files are the API and Git keeps the history.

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

## Upgrading from 0.2.2

**Filtered JSON has changed.** Replace an array read such as `jq '.[].id'`
with `jq '.tasks[].id'` for graph IDs. Use `.items[]` for checklist items.
Running `ready --filter pending --strict --json` keeps the reason for an
incomplete read on stdout, even if the matching lists are empty.

`ready --blocked --json` keeps `blocked`, `needsAttention`, the graph count
when available, coverage and diagnostics. It omits `ready` and `items`.
Use `ready --json` for all three task lists and any open checklist items.

**Statistics have separate groups.** For `stats --json`, move graph
queries like `.total` and `.byStatus.pending` to `.graph.total` and
`.graph.byStatus.pending`. The focused `stats --stale --json` report
keeps `stale` at the top level. In JavaScript, use `computeStats(project).graph`
for a selected graph. Calling `computeStats(tasks)` with a task array
returns the graph counts directly.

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

The library export `lintTasks(files)` is now `lintTaskFiles(files)`.
The extension hook `lintTasks(context)` checks the combined project
during validation.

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

Automatic discovery stops at the Git checkout or worktree root. With no
store or config there or below it, the nearest `ROADMAP.md` wins. A checkout
with no sources of its own no longer inherits a parent project's store,
roadmap or configuration. To use a shared store above the checkout, name
that project explicitly with `--root` or `DIARIUM_ROOT`.

With `--only` or a file, `DIARIUM_ROOT` is only consulted if `diarium` is among what you name. A file
that you name is relative to `--root`, or else to the current directory, and can be outside the project.
For example, `diarie ready ROADMAP.md --extension diarium` reads the file
in your current directory and the store at `DIARIUM_ROOT` when set.

A store still marks the project when you use `--only roadmap`. That read
can proceed while you resolve a conflict between `diarium/` and `.diarium/`.
Reading Diarium requires you to choose one directory first.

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

The Diarium store uses four record types. `<store>` means `diarium/` or `.diarium/`.

| type        | lives in                    |                                                                                 |
| ----------- | --------------------------- | ------------------------------------------------------------------------------- |
| `task`      | `<store>/tasks/*.yml`       | The only graph type eligible to start. Checklists supply candidates separately. |
| `milestone` | `<store>/tasks/*.yml`       | A structural marker (`v1.0`). No effort, no assignment.                         |
| `decision`  | `<store>/decisions/<id>.md` | An architectural choice and its reasoning. Stays open while in force.           |
| `doc`       | `<store>/docs/<id>.md`      | Reference prose.                                                                |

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
