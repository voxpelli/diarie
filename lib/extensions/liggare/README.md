# Liggare extension

Show due code TODOs alongside Diarie’s readiness results. Install
[`liggare-mcp`](https://github.com/voxpelli/liggare-mcp) on PATH and populate a
Liggare ledger before enabling the extension.

```sh
diarie ready --extension liggare
diarie ready --extension liggare --json
```

Add the following to `diarie.config.json` in the project root to enable the
extension by default. Use `diarie ready --no-extensions` to skip it for one run.

```json
{ "extensions": ["liggare"] }
```

Diarie looks for `.liggare/ledger.sqlite` in the project root. Set
`LIGGARE_LEDGER` to use another ledger. Relative paths resolve from that root.

The extension calls `due_todos` over MCP stdio with scanning and experimental
writes disabled. Results reflect the existing ledger and include a file and
line for each reminder. With `--json`, see the `liggare` entry in
`contributions`. If Liggare fails, Diarie keeps the core results, reports
`ELIGGARE` in the contribution and exits with code 1.

Library callers can select the extension by name.

```js
import { loadProject } from 'diarie';

const project = await loadProject({ root: process.cwd(), extensions: ['liggare'] });
const reminders = project.contributions.find(entry => entry.name === 'liggare');
```

## Use Liggare as a checklist source

Select `--source liggare` for due TODOs as checklist items, or combine it with
Markdown sources.

```sh
diarie ready --source liggare
diarie stats --source ROADMAP.md --source liggare
```

This mode counts only due, unresolved TODOs and presents them as open
candidates. It also exposes the original reminder under `reminder` in JSON.
If both modes are selected, the checklist includes the TODOs once. A source
failure stops the command: a missing ledger is `ENOSOURCE`, while an unreadable
or invalid existing ledger is `EREAD`. The requested checklist is incomplete
in either case.

See the [extension roadmap](./ROADMAP.md) for planned improvements.
