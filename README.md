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
from YAML. Edit either source in your editor and review it in Git.

> **Issues and pull requests live on [Tangled](https://tangled.org/voxpelli.com/diarie)** — not on the
> [GitHub mirror](https://github.com/voxpelli/diarie), where issues are disabled and only collaborators
> can open pull requests. See [CONTRIBUTING.md](./CONTRIBUTING.md).

## Why

Issue trackers want to be the system of record. That means a database, which means a daemon, which
means a sync protocol, which means git hooks — and now leaving is a migration project.

`diarie` inverts that. **Git is the database.** The store is ordinary committed files, so your backlog
diffs, branches, merges, and code-reviews like everything else in the repo, and it survives `diarie`
being uninstalled. The CLI is a _reader_ over files you own.

It is built for repos where agents and humans share a backlog, and where the tracker must not become
the thing you cannot leave.

## Install

```bash
npm install --save-dev diarie
```

Requires Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` — the same range npm itself supports.

## Quick start

```sh
npx diarie ready
npx diarie stats
npx diarie validate
npx diarie ready --source ROADMAP.md --source packages/example/ROADMAP.md --json
```

Diarie looks for a YAML store or a `ROADMAP.md`, starting in the current directory
and [searching upward](#choosing-the-project-root).
Markdown roadmaps follow relative links to nested `ROADMAP.md` files within the project.
Use `--root` to choose the project and resolve relative sources and configuration.
If both exist at the selected root, both are read. Pass `--source diarium` or
`--source ROADMAP.md` to read only one. Use repeatable `--source` to combine providers.

A linked roadmap that is missing, unreadable, or outside the project is not read. The
rest of the answer still is, with a warning and `partial` coverage. `validate` and
`ready --strict` then exit 2. `ready --filter --json` is a bare array with no room for
either, so use `--strict` there.

```sh
diarie ready --source diarium --source ROADMAP.md --source liggare
```

This shows graph readiness from YAML alongside Markdown checkboxes and due
code TODOs. In a mixed view, `stats` keeps checklist counts separate from
graph status and stale claims, and `total` counts graph tasks. See the [roadmap source](lib/extensions/roadmap/README.md)
and [Diarium source](lib/extensions/diarium/README.md) for their contracts.

`ready` presents unchecked boxes as open candidates. Readiness requires a task
graph with explicit states and dependencies. `ready --filter pending` selects
unchecked boxes, and `--filter completed` selects checked boxes. `stats` counts both.
`validate` checks the structure Diarie reads. A document with zero checkboxes
succeeds. A missing explicitly selected file reports `ENOSOURCE` and exits 1.

Use Markdown headings and subheadings to group checklist items. The text view
groups items by roadmap file and heading path in document order. Each item
keeps its file and line. Terminals supporting OSC 8 get VS Code links. JSON
includes the heading path, links, and issue references on each item.

Source extensions implement protocol 1 snapshots through `diarie/extensions`.
Facts distinguish graph declarations, checklist observations, and explicit
relations; a versioned snapshot also carries native diagnostics and structured
coverage. The projections used by `ready` and `stats` retain the familiar task
and candidate views. Contributors can supply a separate `lintTasks()` hook for
`validate`. The command calls lint hooks without running reminder contributions. Explicitly
selecting Liggare as a source validates its read-only ledger response.
Library callers can use `lintProject()` for the combined report.

See the [source extension contract](lib/extensions/CONTRACT.md) for the
discriminated unions, identity rules, and external-package requirements. The
remaining [experiments](lib/extensions/EXPERIMENTS.md) are intentionally not
part of protocol 1.

### Explain the setup to an agent

Run `diarie how` from the project, or pass the same `--root`, `--source` and
extension flags you would pass to `ready`. Use `--json` for structured output.
Use it from an agent skill to get project-specific guidance at runtime.
It describes the active sources and extensions and cites examples of prose,
tables or other content present in the selected roadmaps that the checklist
leaves out. It reads Markdown for this report and does not query Liggare.

Extension authors should provide `how()` with coverage and limitations, and can add a
`displayName`, `description` and `url` for it to show. The
method is optional. From Node.js, use `howProject()` for the same report.

### Include due reminders

The Liggare extension is a separate package, so that an ordinary install carries no MCP
client. Install it next to diarie with `npm install --save-dev diarie-liggare`.

Use `diarie ready --extension liggare` with `liggare-mcp` on PATH and an existing
ledger. To enable it by default, add `diarie.config.json` in the selected directory.

```json
{ "extensions": ["liggare"] }
```

Explicit `--extension` flags replace configured names. `--no-extensions` skips
configuration.

An extension is named by what follows `diarie-`, or by the scope it is published in.
So `foo` is the package `diarie-foo`, and `@me` is `@me/diarie`. A full package name works too.
Diarie looks in the project, then up to the root of its repository, then beside its own install.

**An extension is code that runs as you.** A clone can bring both a `diarie.config.json` and the
package it names, so the config alone is not enough to run code from a project:

* When Diarie is installed in the project, its config is followed. You run the project's code already.
* Any other Diarie, such as a global one or `npx`, only follows it to extensions installed beside
  Diarie itself. Otherwise it stops with `EUNTRUSTED`.
* An extension or source that you name in a flag always loads.

With `npm link`, Diarie is not in the project, so name the extensions in flags. `liggare` also starts
the `liggare-mcp` found on your PATH. `--no-extensions` turns them all off. Try `hello-world` for a
[working example](lib/extensions/hello-world/README.md).

See the [Liggare extension README](packages/diarie-liggare/README.md) for setup and usage.
To write one, start from the [hello-world example](lib/extensions/hello-world/README.md) and
hold it to the contract with `checkExtension()` from `diarie/extensions/testing`.

An extension can bring evidence that an open task is already done. `ready` lists it under
"Worth checking", and as `worthChecking` in JSON. It never changes what is ready.

`diarie reconcile --extension <name>` goes further. For each of those tasks it prints the edit that
would settle it, and it also finds completed tasks that depend on, or contain, unfinished ones. It changes nothing
itself. To leave a task open, answer the claim in the task:

```yaml
answered:
  - 'c2d9e77816 the mistyped key is left'   # the commit or address, then why it is still open
```

An answer settles that claim only, so a later one is raised again. So is the same one after a squash
merge or a rebase, since the commit then has a new name. `reconcile` shows the old answer beside it,
and what to change it to. An issue on GitHub has no such
field, and opening it again counts as the answer. A commit about an issue is not raised until it is
merged. `--all` shows both kinds. In JSON they are always there, under `settled` and `unmerged`.

It exits 0 whatever it finds, unless `--strict` is given. That exits 2 on a disagreement, and also when the evidence is
partial or missing, so in CI it needs the full Git history.

The adapter calls `due_todos` over stdio with scanning and experimental writes
disabled. Results reflect the existing ledger in `.liggare/ledger.sqlite` or the
path selected by `LIGGARE_LEDGER`. The unfiltered readiness view presents reminders
with source links. JSON puts them in `contributions`. A failed extension produces
a diagnostic alongside the core result and exits 1. Contribution diagnostics use
`ELIGGARE` for the Liggare adapter and `EEXTENSION` for other contributors; these
are contribution-result codes, not thrown `InputError` codes in the table below.

### Use the library

```js
import { computeReady, computeStats, loadProject } from 'diarie';

const project = await loadProject({ root: process.cwd(), extensions: ['liggare'] });
const readiness = computeReady(project);
const stats = computeStats(project);
const { contributions, coverage, snapshots, validation } = project
```

Library callers can select extensions by name or pass trusted contributor objects with `name`, an optional
`dependencies` array of extension names, and an asynchronous `contribute` method.
Diarie uses `plugin-importer` to find extension packages and put them in the order of their
dependencies. A contribution
can provide a `due` array of reminders or a `messages` array of display text. The CLI handles formatting and exit codes.

Trusted source objects implement the public `SourcePlugin` contract. External
packages such as `diarie-liggare` use `diarie/extensions`. Select one with
`--source foo`, `--source @me` or the full package name. `ROADMAP.md` and `docs/plan.md` cannot be
such names, so they are files. A file that could be one needs `./`, as in `--source ./foo`.
Each extension call has 30 seconds, or the `timeout` option in milliseconds.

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

That gives you `diarium/tasks/tasks-<slug>.yml`:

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
```

Then:

```bash
diarie ready       # what can I start right now?
diarie stats       # counts, plus stale in-progress claims
diarie validate    # the whole store: dangling deps, bad enums, cycles, records, stray files
```

`diarie ready` walks the dependency graph and shows only work whose blockers are done. `deps` blocks;
`parent` nests (an epic is a task with children, not a special type).

Note there is **no `blocked` status**. Blocked is _computed_ from the graph, not stored on the row — so
it cannot go stale, and you cannot forget to unset it when the blocker lands.

## Commands

|                    |                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `diarie init`      | Create a `diarium/` store · `[--slug <name>] [--dotted]`                                                             |
| `diarie ready`     | List the work that is ready to start · `[--filter <status>] [--blocked] [--strict] [--json]`                         |
| `diarie reconcile` | Show where tasks disagree with other evidence, and what to edit · `[--extension <name>] [--all] [--strict] [--json]` |
| `diarie how`       | Explain the selected sources, extensions and their coverage · `[--json]`                                             |
| `diarie stats`     | Totals, ready, blocked, stale claims · `[--stale] [--days <n>] [--json]`                                             |
| `diarie validate`  | Check the whole store — tasks, records, stray files · `[--json]`                                                     |
| `diarie migrate`   | One-way import of a [beads](https://github.com/gastownhall/beads) export                                             |

For YAML readers, `--root <dir>` points at a project explicitly; otherwise Diarie first consults
`DIARIUM_ROOT` and then searches upward from the cwd, like `git` does. See
[Choosing the project root](#choosing-the-project-root) for precedence and the `migrate` exception.

## A missing store is an ERROR, not an empty backlog

This is the design decision the tool is built around, and it is why the exit codes are worth reading.

Point most tools at a project that tracks its work elsewhere and they print nothing and exit 0 — which
is indistinguishable from _"you have no work left."_ Those are opposite situations, and conflating
them is how a broken tracker gets reported as a clean sprint.

So:

| exit  | meaning                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0** | The answer is on stdout. An **empty but present** store is a legitimate answer. A bare `diarie`, or `--help`/`--version`, also exits 0 — with the help on stdout.                        |
| **1** | Input or operational failure. A machine-readable `code` says how: `ENOSTORE`, `EUSAGE`, `EEXIST`, `ETWOSTORES`, `ELEGACY`, `ELOSSY`, `EPLUGINSTORE`, `ECONFIG`, `EUNTRUSTED`, `ENOSOURCE`, or `EREAD`. |
| **2** | It ran, and the answer is **no**: the store is unsound (`validate` found errors, or `ready --strict` on a store with dropped rows or dropped files).                                     |

With `--json`, an error is a JSON object on **stdout**, not a message on stderr:

```console
$ diarie ready --json --root /tmp/not-a-project
{
  "error": "no diarium/ (dotted or not) in /tmp/not-a-project — run `diarie init` there, or point --root somewhere else",
  "code": "ENOSTORE"
}
$ echo $?
1
```

So a script can tell _"this project tracks its work elsewhere"_ from _"this project has no work left"_ —
which is the entire point. Ask for `--json`, and never discard the exit code.

The codes are part of the machine contract:

| code           | meaning                                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ENOSTORE`     | The selected project has no readable current Diarium store. A legacy `.diarie/` is named with a migration remedy. |
| `EUSAGE`       | Invalid command, option, positional, filter, slug, source selection, `migrate` export, or retired `TASKS_ROOT`.   |
| `EEXIST`       | `init` or `migrate` would overwrite or create a store on an occupied path.                                        |
| `ETWOSTORES`   | Both `diarium/` and `.diarium/` exist; Diarie refuses to guess.                                                   |
| `ELEGACY`      | `init` or `migrate` refuses to create a second/current store beside legacy `.diarie/`.                            |
| `ELOSSY`       | Migration found live export data it cannot carry and refuses before writing.                                      |
| `EPLUGINSTORE` | Upward discovery landed inside `CLAUDE_PLUGIN_ROOT`; use an explicit project root.                                |
| `ECONFIG`      | Extension/project configuration, dependency ordering, or extension loading failed.                                |
| `EUNTRUSTED`   | `diarie.config.json` names an extension that only a project without its own Diarie could supply.                  |
| `ENOSOURCE`    | An explicitly selected source is missing.                                                                         |
| `EREAD`        | A selected source exists but could not be read.                                                                   |

A bare `diarie` (or `diarie --help`) is help on stdout with exit 0 — you asked for orientation, so
orientation is the answer in every mode. A **flag standing where a command belongs** is not that:
`diarie --json ready` exits 1 with `EUSAGE`, because the command was given and would otherwise be
silently discarded. `git --short status` refuses for the same reason.

`ready --strict` exits 2 if the store is unsound: the loader rejected a field, a whole **file** went
unread, a row survived but could not be made sense of, a source covered only part of its input, or
validation found an error, such as a dangling dep or a cycle. A queue that is empty because
everything is claimed is fine. Use it in a hook or CI step that must not
proceed on a store it cannot trust.

A file in `tasks/` that is not named `tasks-<slug>.yml` is one of those: `tasks_backlog.yml` is one
keystroke from correct and nothing reads it, so its rows are missing from every count. Both readers
name it, and `--strict` refuses. Prefix the name with a dot to keep a file there and have it ignored.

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

When `--epic` splits tasks over several files, dependencies between those files are written as
`slug/id`. Bullets under `## Acceptance Criteria` become acceptance criteria, wrapped lines included.
Any other text in that section stays in the description.

`--force` only permits overwriting files the migration emits into the one current store. It is not
a destructive mirror: unrelated files already in the store remain, and generated files absent from
the new export are not implicitly deleted. It cannot choose between `diarium/` and `.diarium/`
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

> Upgrading from `.diarie/`? `git mv .diarie diarium` (or `.diarium`). Until you do, diarie names
> the old directory and the command rather than reporting an empty backlog — a store at a retired
> name is still your store.

## Choosing the project root

When no `--source` is selected, read commands resolve the project root in this order:

1. explicit `--root <dir>`;
2. `DIARIUM_ROOT`;
3. upward search from the current directory.

The search takes the nearest **store**. A `ROADMAP.md` found on the way does not hide a store above
it, because packages inside a project often have one. If the store's own directory has a
`ROADMAP.md`, that is read too. `diarie how` names a roadmap the search went past.

A git repository is a boundary for roadmaps. If the repository has a `ROADMAP.md` and no store, the
roadmap is used and a store outside the repository is not. A `ROADMAP.md` outside the repository is
never used. Without any store, the nearest `ROADMAP.md` wins.

With explicit sources, Diarium-containing selections consult `DIARIUM_ROOT` before using cwd.
Markdown-only and Liggare-only selections do not consult a Diarium environment hint; use `--root`
to target another project. Explicit sources do not perform upward search.

An explicit `--root` wins without consulting `TASKS_ROOT`. Without an explicit root, selections
that include Diarium and the default no-`--source` discovery path treat `TASKS_ROOT` as a retired
spelling and produce `EUSAGE`. Markdown-only and Liggare-only selections do not consult either
Diarium root variable. If both environment names are present with different values on a path that
consults them, Diarie refuses instead of silently reading one of two projects.

An empty `--root ''` is `EUSAGE`. Empty `DIARIUM_ROOT` and `TASKS_ROOT` values are treated as unset,
so they retain discovered-root plugin protection rather than becoming an explicit bypass. The same
non-empty `--root` rule applies to `init` and `migrate` before either command can write.

An explicitly selected root may intentionally be inside `CLAUDE_PLUGIN_ROOT`. Automatic upward
discovery, including `--source diarium` without an explicit root, refuses a plugin's own committed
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

Being outside the ready-walk does not mean being unchecked. `diarie validate` reads the **whole**
store: the task files, every record's frontmatter, and anything else it finds. A record is held to
the same field rules a row is, plus two only a file can break — its `type` must match the directory
it lives in, and its id must match its filename. A stray file or a misspelled directory is reported
as a warning rather than passed over, because a region of the store nothing reads is not an empty
one. Prefix a name with a dot to keep something there and have it ignored.

## Library

`diarie` is a library with a bin. Project-level readers compose Markdown and extension sources while
the published pure functions retain the incoming core task semantics:

```js
import { computeReady, computeStats, howProject, lintProject, loadProject } from 'diarie'

const project = await loadProject({ root: '/path/to/project', sources: ['ROADMAP.md', 'diarium'] })
const { ready, blocked, needsAttention, candidates } = computeReady(project)
const stats = computeStats(project)
const explanation = await howProject({ root: project.root, sources: project.sources })
const validation = await lintProject({ root: project.root, sources: project.sources })
```

The Diarium-specific `loadTasks()` and `loadTasksWithWarnings()` exports read a resolved YAML project
root. Source-neutral enums and readiness vocabulary come from `diarie/schema`.

`needsAttention` is the third partition, and it matters: a row whose _required_ fields are malformed is
**broken**, not merely non-workable. It is never silently dropped — dropping a bad row hides it from the
human whose typo it is.

## Reading the store honestly

Two rules the reader follows, which you may want to follow too:

* **A guard that DROPS a value must also REPORT it, naming the consequence.** Not `invalid priority`, but
  _"invalid priority `urgent` — it will be treated as `medium`"_. The consequence is the part that tells
  you whether to care.
* **Represent the malformed row; never delete it.** `validate` is the authority that rejects. The
  reader's job is to be honest.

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
