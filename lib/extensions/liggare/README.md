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

Library callers can import the factory from Diarie and pass it to the loader.

```js
import { liggare, loadProject } from 'diarie';

const project = await loadProject({ root: process.cwd(), extensions: [liggare()] });
const reminders = project.contributions.find(entry => entry.name === 'liggare');
```
