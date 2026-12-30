# Did both reviewers test the same archive?

Try [the release exercise](../release/README.md) with a Markdown reader first.
Then try enforcing one rule for that project. Both checked boxes must
link to the same build. This private example package supplies a validation
rule. It never opens a link, changes a task or certifies that a test passed.

## Give the rule two results

From the repository root with dependencies installed, make a copy of the
example and install the rule only in that copy.

```sh
plan=$(mktemp -d)
cp -R examples/release/. "$plan"
mkdir -p "$plan/node_modules"
cp -R examples/archive-check "$plan/node_modules/diarie-archive-check"
node cli.js how --root "$plan" --extension archive-check
```

In the copy, replace the Linux checkbox in `ROADMAP.md` with this line.

```md
* [x] Check the [archive](https://builds.example.org/a31e42f)
```

Replace the Mac checkbox in `package/ROADMAP.md` with this one.

```md
* [x] Check the [archive](https://builds.example.org/b52ad18)
```

```sh
node cli.js ready --root "$plan" --extension archive-check --strict
node cli.js validate --root "$plan" --extension archive-check
```

Both boxes are checked, so there are no open candidates. Validation exits
2 and cites the two lines. Keep the earlier Mac result in a separate
paragraph outside the list. After a successful retest of `a31e42f`, update the Mac link
and validate again. Try copying the Mac box or removing its file.

Now put `> ` before the Mac checkbox. Its link still matches. Is the quote
a current result or an example from the previous release? Look at the
source before accepting it.

```sh
node cli.js ready --root "$plan" --extension archive-check --filter completed
node cli.js validate --root "$plan" --extension archive-check
```

Diarie still lists both boxes. The second has a `[quoted]` annotation.
This project requires an unannotated result. Its rule rejects the quote
and points to the line to review. A checkbox in a footnote gets the same
treatment. Keep the quote and add the new result on a separate line
outside it. One direct result passes if the links agree. Two direct
results fail and the error points to both. This rule belongs to the project.

## How it works

The [rule](./index.js) expects one plain box titled “Check the archive” under
each of `Release / Linux` and `Release / Mac`. Each needs one distinct link
in the form `https://builds.example.org/<id>`, with 7 to 40 lowercase hex
digits. It compares the full links as written. The same link could serve
different bytes. Keep the test records.

`lintTasks()` receives the checklist that Diarie read. Reopening the root
roadmap could silently check the wrong release when someone selected
other files. The rule reads no extra files, so it reports `fileCount: 0`.
Use the same object with the library.

```js
import { lintProject } from 'diarie';

import archiveCheck from './examples/archive-check/index.js';

const report = await lintProject({
  root: process.cwd(),
  files: ['examples/release/ROADMAP.md'],
  extensions: [archiveCheck],
});
console.log(report.errors);
```

This last example uses the original files, so it reports a missing Linux
build link and an open Mac check. Removing the extension leaves ordinary
Markdown links that any reviewer can compare.
