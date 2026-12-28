# Diarie Markdown prototype

Read checkboxes from the roadmaps you already maintain. Each result includes checked state, heading context, and a file and line number. JSON also includes written links and issue references.

Requires Node.js 22.13+ in the 22 line, or Node.js 24+.

```sh
npm install
node cli.js list --root /path/to/pi-extensions --state open
node cli.js list --root /path/to/pi-extensions --json ROADMAP.md extensions/pi-scratchpad/ROADMAP.md
npm test
```

With no file argument, `list` reads `ROADMAP.md` from the current directory or `--root`. Pass additional files explicitly. `--state` accepts `all` (the default), `open` (unchecked), and `checked`. A successful read with zero matches exits 0. A missing source exits 1 with `ENOSOURCE` in JSON mode. One unreadable input fails the whole invocation.

The prototype reads GitHub-flavored Markdown task lists, including nested and quoted tasks. It returns the first paragraph of each item as plain text, including wrapped lines. It ignores code examples and frontmatter. Links are returned as written, and issue shorthand stays unresolved. Heading paths provide context for interpreting unchecked boxes under sections such as “Superseded” or “Deferred.” Prose bullets, version tables, and external issue status require additional readers or explicit conventions.

## Extensions

To include due reminders by default, add `diarie.config.json` in the project
directory selected by `--root` (default current directory).

```json
{ "extensions": ["liggare"] }
```

With no config, the default is Markdown alone. Repeat `--extension NAME` to
replace the configured list for one invocation. Duplicate names run once.
Use `--no-extensions` to skip configuration and all adapters. Combining this
flag with an explicit selection is a usage error. The earlier `--liggare`
spelling remains a shorthand for `--extension liggare`.

Only built-in names are accepted. Currently the only one is `liggare`.
Invalid configuration returns `ECONFIG` and an invalid flag selection returns
`EUSAGE`. Both exit 1 and print a JSON error on stdout with `--json` or `-j`.

## Due reminders

Run the following from this prototype directory with `liggare-mcp` on your PATH and
a ledger already populated by Liggare. The server has its own Node requirements.

```sh
node cli.js list --root /path/to/project --state open --extension liggare
```

Example output from a seeded ledger

```text
[ ] Prepare release — ROADMAP.md:2 (Release)
1 of 1 checkboxes across 1 source file(s).

Due in Liggare (1)
TODO [2020-01-01] remove legacy reader — /path/to/project/legacy.js:1
```

Source locations are VS Code links on terminals supporting OSC 8. Piped output
keeps plain file and line labels. JSON adds a separate `liggare.due` array with
each reminder's ledger ID, term, condition, title and source. The state filter
applies only to roadmap items.

The adapter opens a stdio session in the project root and pages through
`due_todos` with scanning and experimental writes disabled. Results reflect
the existing ledger and can lag edits. The default ledger is
`.liggare/ledger.sqlite` under the selected root. Set `LIGGARE_LEDGER` to use
another existing ledger. Relative paths resolve against the selected root.
If the ledger or server is unavailable or a page fails validation, the command
keeps the roadmap, reports the error (`liggare.code` is `ELIGGARE`) and exits 1.

## Trial on existing roadmaps

| Source | Checkboxes | Unchecked |
| --- | ---: | ---: |
| [pi-extensions root](https://github.com/voxpelli/pi-extensions/blob/main/ROADMAP.md) | 114 | 81 |
| [pi-scratchpad](https://github.com/voxpelli/pi-extensions/blob/main/extensions/pi-scratchpad/ROADMAP.md) | 188 | 92 |
| [ai-tickvm root](https://github.com/voxpelli/ai-tickvm/blob/main/ROADMAP.md) | 152 | 152 |
| [Pocket Relay](https://github.com/voxpelli/ai-tickvm/blob/main/games/pocket-relay/ROADMAP.md) | 207 | 207 |

Counts are from the GitHub snapshots used for the trial. They measure checkbox coverage. For example, the `pi-extensions` release roster and lead “Next step” are largely tables and prose. The `ai-tickvm` portfolio assigns proof through issue-linked prose as well as checklists. Both can stay in their current form while the reader gains additional views.

## Carrying over Diarie conventions

The prototype shares Diarie’s output helpers and input error type. It keeps
explicit root selection, structured diagnostics, and the distinction between
missing sources and a successful empty read. Config lookup stays local to the
selected root so a parent project cannot silently enable an adapter.

Keep the YAML reader’s existing command shapes for current callers. A future
Markdown readiness view needs explicit task states, stable IDs and declared
dependencies before it can apply Diarie’s graph rules. Unchecked boxes and
due reminders each retain their own meaning. Reserve exit 2 for a negative
validation or readiness verdict.
