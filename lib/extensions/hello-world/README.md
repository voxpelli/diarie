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

The [extension contract](../CONTRACT.md) defines the context and the result. The context
holds the project root and a frozen copy of the checklist items and tasks. An extension can
add messages, reminders and coverage, and can never change what is ready. It can name
other extensions in `dependencies` to run before it.

## Make your own

Create a package named `diarie-<name>`, with the extension as its default export.

```json
{
  "name": "diarie-example",
  "version": "1.0.0",
  "type": "module",
  "exports": "./index.js",
  "peerDependencies": { "diarie": ">=0.3.0" }
}
```

```js
/** @import { ExtensionPlugin } from 'diarie/extensions' */

/** @type {ExtensionPlugin} */
const example = {
  name: 'example',
  displayName: 'Example',
  description: 'Counts checkboxes.',
  url: 'https://example.com/diarie-example',
  async contribute ({ items }) {
    return { messages: [`Read ${items.length} checkboxes.`] };
  },
};

export default example;
```

To read tasks from somewhere, add a `readSnapshot()` method. To check a
project rule during validation, use `lintTasks()`. You can use any combination
of these methods. A rule can check the selected tasks and checklist items
without reading any files itself.

Install it in a project and run `diarie ready --extension example`. Then hold it to the
contract in its own tests.

```js
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkExtension } from 'diarie/extensions/testing';

import example from './index.js';

test('keeps to the extension contract', async () => {
  assert.deepEqual(await checkExtension(example, { root: import.meta.dirname }), []);
});
```

## From the library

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
