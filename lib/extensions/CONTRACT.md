# Source extension contract (protocol 1)

External source packages implement `SourcePlugin` from `diarie/extensions`. A source
returns a versioned snapshot; Diarie validates the snapshot before combining it with
other sources.

```js
import { providerId } from 'diarie/extensions';

/** @satisfies {import('diarie/extensions').SourcePlugin} */
const source = {
  name: 'example',
  async readSnapshot ({ root }) {
    return {
      protocol: 1,
      provider: providerId('example'),
      scope: root,
      facts: [],
      diagnostics: [],
      coverage: [{ scope: root, claim: 'all example records', state: 'complete' }],
    }
  },
}
```

## Facts

Protocol 1 has a discriminated `Fact` union:

* `declaration` owns an authored, namespaced key and declares a task or epic.
* `observation` keeps provider-local identity and may refer to a declaration. Checklist
  observations never become graph nodes by themselves.
* `relation` has an explicit semantic. `depends-on` and `contains` affect validated
  graph readiness; `links-to` is navigation only. A relation to or from a key that is not declared
  exactly once is an error, and holds the declared task back.

Every fact carries a location: a source span, or just `{ file }` when no more is known. Never
invent a line. What is not in a file, such as an issue, has `{ url }` instead, though a
checklist item needs a file. Use the `line` unit where you can: Diarie links to the line of a `line` span,
counted from 1, and only to the file otherwise. A `nativeId` is unique within one snapshot, and
promises nothing beyond it. An observation `about` a key that nothing declares is an error.

A provider must preserve conflicting assertions and
their locations; later source order is never a conflict-resolution policy. Diarie reports a
second, different parent for the same child. Do not derive
a durable key from a title, heading, file/line location, or provider-local observation ID.

`FactKey` identity is the pair of `namespace` and `id`, not the concatenated
`namespace/id` string. Components may contain `/`; protocol 1 does not reserve it.
Diarie may display the pair as `namespace/id`, but internally compares and resolves the
structured components. If two different pairs produce the same display string, Diarie
reports an ambiguous projection rather than silently treating them as one declaration.

## Diagnostics and coverage

Snapshots carry native diagnostics with `error`, `warning`, or `notice` severity.
Coverage is a discriminated union of `complete`, `partial`, and `unknown`; the latter
two require a reason. Reading every page of a capped view is not complete coverage of the
underlying source, and an empty capped view is still incomplete.

A snapshot carries at least one coverage entry. A source that cannot tell says `unknown`.

`ready` and `stats` repeat error diagnostics, and warnings with an `effect`: `changed` when input
was altered, `omitted` when it was left out. Other warnings and all notices belong to `validate`.

Diarie checks the combined graph for duplicates, dangling references and cycles. A source that
reports its own sets `metadata.validatesGraph`, so that Diarie does not repeat them.

The runtime exports `parseSnapshot()`, `assertSnapshot()`, `isSnapshot()` and
`parseContribution()`. They reject unknown protocol versions and unknown fields instead of silently dropping provider input.

## Names

`name` is the machine name. It selects the extension, so it is lowercase and follows the package
name. Three optional fields are for people, and `diarie how` shows them:

* `displayName`, such as `Diarium` for `diarium`;
* `description`, a single line;
* `url`, an `http` or `https` address to read more at.

## Contributors

Sources state, contributors relate, core computes. A `ContributorPlugin` has a `contribute()`
method. It receives a frozen copy of the tasks, items and facts that the sources stated, and
returns any of:

* `messages`, plain text shown beside the answer;
* `due`, reminders with a file and line;
* `coverage`, in the same form as a source. Partial coverage is shown and makes `ready --strict`
  refuse, unless all the extension brings is evidence;
* `observations`, evidence that a task is further along than its status says. It needs `coverage`
  beside it, also when the list is empty, so that finding nothing is not taken for agreement.

Nothing it returns can change what is ready. Optional `how()` and `lintTasks()` methods explain
the extension and add to `validate`.

### Evidence

An observation with the role `evidence` is `about` the key of a declared task, and claims that
something `completes` it. Its location is a file, or a `revision` for what the project's history
says. A `revision` is a commit hash of 7 to 64 digits. Its `date` is the day it was said, in UTC. `merged` says whether it has reached the default branch.
Leave it out when that is not known, and say so in `messages` if it matters.

The extension says what it found and does not judge. Diarie compares it with the task, and shows
it under "Worth checking" when the task is still open and has not answered it. A task answers in
`answered`, a list where each entry is a revision of at least 7 characters or an address, and then
why the task is still open. A source whose tasks have no place for that gives `reopened`, the day
the task was last opened again. Evidence that is not `merged` waits, if the task lives at an
address and not in a file. A
checked checklist item `about` an open task is shown the same way. Evidence about a task that no
source declares is an error in the extension. `diarie reconcile` compares the same evidence, and
adds the edit to make. The keys to use are in the `facts` it is given.

## Failures and time

Every method receives an `AbortSignal` in its context and has 30 seconds, or the `timeout` that a
library caller sets. Close connections and child processes when the signal aborts.

* A selected **source** that fails ends the run. An unreadable source is not an empty one. Throw
  an error with the code `ENOSOURCE` when there is nothing to read; anything else is `EREAD`. An
  answer of the wrong shape is `ECONFIG`.
* A failing **contributor** is reported beside the answer, and exits 1. Its error may carry a
  `code` of its own, in capitals and starting with `E`. Without one it is `EEXTENSION`. When its
  `lintTasks()` fails, validation is incomplete rather than passed.

## Checking an extension

`checkExtension(extension, { root })` from `diarie/extensions/testing` calls an extension against
a project it can read and returns what is wrong with it, as a list that is empty when nothing is.
It checks the shapes above, and that the extension:

* answers the same way twice;
* names only files that exist, with paths from the project root;
* states the same facts in `lintSnapshot()` as in `readSnapshot()`;
* does not claim to have read all of a project that does not exist;
* stops when its signal is aborted.

A contributor can be given `tasks`, `items` and `facts` to work with. The built-in extensions and
`diarie-liggare` are held to this too.

## Package boundary

An extension package is named `diarie-<name>`, or `@scope/diarie`, and is selected by that
name. It must:

* import the public `diarie/extensions` contract and never import Diarie repository paths;
* have a default export whose `name` is the name it is selected by;
* be reachable through the `default` condition of its `exports`, since `import` alone is not found;
* declare every runtime dependency in its own package;
* keep routine reads read-only and put no write/sync action behind source loading;
* provide its own package tests, declarations, README, and packed-package smoke test;
* report source-read failures with a machine-readable `ENOSOURCE` or `EREAD` code where
  applicable; malformed snapshots are reported as `ECONFIG`.

[`diarie-liggare`](../../packages/diarie-liggare/README.md) is the maintained
external-package example.

## Compatibility

Protocol 1 replaces the former `readSource() -> graph/checklist` shape. Project-level
`tasks`, `items`, `computeReady()`, and `computeStats()` remain projections over the
combined snapshots. Contributor extensions have the separate contract above.
