# Hello World extension

Run this built-in example against a project with a Markdown roadmap or YAML
store. It adds a greeting to the readiness output.

```sh
diarie ready --extension hello-world
```

With `--json`, the result includes a contribution like this one.

```json
{ "name": "hello-world", "messages": ["Hello from Diarie!"] }
```

The [extension contract](../../extensions.js) defines the context and result.
Each built-in module exports an extension object as its default export. The
object supplies a name and an async `contribute` method. The context
contains the project root, Markdown items and YAML tasks. An extension can add
messages or due reminders. It can optionally name registered dependencies to
run before it. This example only supplies a message and has no dependencies.

Library callers can write an object that uses the same contract.

```js
import { loadProject } from 'diarie';

const project = await loadProject({
  root: process.cwd(),
  extensions: [{
    name: 'example',
    async contribute ({ items }) {
      return { messages: [`Read ${items.length} checkboxes.`] };
    },
  }],
});
```

Extensions can also provide a `how()` method for `diarie how`. Describe what the
extension reads and any limitations that matter to an agent. The greeting
extension leaves this optional hook unset.
