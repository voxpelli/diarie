# Extension contract (protocol 1)

An extension implements `ExtensionPlugin` from `diarie/extensions`. It has at least one of:

* `readSnapshot()`, which states tasks. It returns a versioned snapshot, which Diarie validates
  before combining it with what other extensions state.
* `contribute()`, which [adds information](#information) about tasks, whoever stated them.
* `lintTasks()`, which [checks the selected project](#validation-rules) during validation.

```js
import { providerId } from 'diarie/extensions';

/** @satisfies {import('diarie/extensions').ExtensionPlugin} */
const example = {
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

A checklist payload may include a non-empty `annotation` for context that
belongs beside the title. For example, Liggare supplies `TODO [+typescript]`
when that condition prompted the entry. The CLI shows it before the title.
The library and JSON keep the two fields separate. An annotation is display
text. It has no effect on identity, grouping, or readiness. A reminder can
use the same field in place of its default marker. Include the term and
condition in the annotation if both should be visible. The structured
fields remain available to callers.

The Markdown reader sets `hasStrikethrough: true` when a checkbox's own
paragraphs contain Markdown strikethrough, including a crossed-out link.
Nested checkboxes have their own context. Other providers may omit the field.
Titles, links and checkbox counts stay intact. A project rule can decide
whether a crossed-out result still counts as evidence.

Every fact carries a location. Use `{ file }` if the line is unknown.
For a `line` span, `start` and `end` are inclusive and count from one.
For example, a checkbox on line 5 with a link on line 6 can have
`{ file: 'ROADMAP.md', start: 5, end: 6, unit: 'line' }`. Diarie links
to line 5. Contributors can cite both lines using the fact’s `at` field.

An issue can have `{ url }` instead. Diarie copies the address to `task.url`
when projecting the declaration. A checklist item needs a file. A `nativeId`
is unique within one snapshot. An observation `about` a key that nothing
declares is an error.

A provider must preserve conflicting assertions and
their locations; the order of extensions is never a conflict-resolution policy. Diarie reports a
second, different parent for the same child. The row shows one parent
chosen by structured key. Every parent waits for a child task, but only
an explicit dependency makes a known milestone a prerequisite. Do not derive
a durable key from a title, heading, file/line location, or provider-local observation ID.

`FactKey` identity is the pair of `namespace` and `id`, not the concatenated
`namespace/id` string. Components may contain `/`; protocol 1 does not reserve it.
Diarie may display the pair as `namespace/id`, but internally compares and resolves the
structured components. If two different pairs produce the same display string, Diarie
reports an ambiguous projection. For either a display collision or a duplicate declaration,
Diarie withholds evidence and suggested edits for that ID until it identifies a single task.
Unrelated tasks can still be compared.

A declaration may set `qualifiedOnly: true` when its short ID has no meaning in
this project. For example, GitHub may include a blocker from another repository.
A contributor matching commit text must then require `owner/repo#9` or the full
issue URL for that blocker, even when it is the only issue 9 in the snapshot.
This affects how contributors interpret references. The key, relations and
readiness stay the same.

## Diagnostics and coverage

Snapshots carry native diagnostics with `error`, `warning`, or `notice` severity.
Every snapshot has at least one coverage entry. Its `scope` names where
the extension looked, `claim` says what it set out to read there and
`state` says how much it could read. Both `partial` and `unknown` require a reason.

Use an optional `note` when the count needs context even after a complete read.
For example, six checked boxes might sit beside 24 planned entries in a
table. The CLI shows the note alongside results and preserves it in JSON
coverage. Keep the note short and self-contained. It has no effect on
`--strict`. If a selected file was unreadable, report partial coverage and
the reason even when a note is present.

For example, a read of [named files only](roadmap/README.md#limit-the-read-to-named-files)
can be `complete` even with a broken link. If the read includes linked
roadmaps, that broken roadmap link makes it `partial`. Use `unknown` when
the source cannot tell whether it returned everything.

`ready` and `stats` repeat error diagnostics, and warnings with an `effect`: `changed` when input
was altered, `omitted` when it was left out. Other warnings and all notices belong to `validate`.
Notices from both snapshots and `lintTasks()` appear on stdout and in the
JSON report’s `notices` array when present. A notice cannot fail validation.

When the diagnostic points to a specific character, its `at` may be a
`SourceExcerpt`. For example, `{ file: 'plan.csv', line: 2, column: 3, text: '😃?' }`
points to the question mark. Count lines and UTF-16 columns from one. Quote
only the relevant part of one line. Set `startColumn` when the quoted text
starts later in the line. The error can be immediately after the final
character. Omit the excerpt when the location is unknown.

Keep the reason in `message`. The library exposes the original diagnostics
on `project.diagnostics`. Readers include an optional `excerpts` array
beside errors and warnings. `lintTasks()` can also supply `excerpts` in
its validation report. An excerpt provides context and has no effect on
severity, coverage or readiness.

Diarie checks the combined graph for duplicates, dangling references and cycles.
Set `metadata.validatesGraph` only if the extension reports its own graph errors.
When it does, Diarie avoids repeating its local checks in the output.

Each group of mutually reachable tasks gets a closed example path through its
blockers. In `plan/A → plan/B ⊃ plan/A`, A depends on B and B contains A.
Neither can go first. If another source introduces the cycle, the diagnostic
points to a relation the local check could not see. Fix that cycle and check
again, since the same group may contain other cycles.

The runtime exports `parseSnapshot()`, `assertSnapshot()`, `isSnapshot()` and
`parseContribution()`. They reject unknown protocol versions and unknown fields instead of silently dropping provider input.

## Names

`name` is the machine name. It selects the extension, so it is lowercase and follows the package
name. Three optional fields are for people, and `diarie how` shows them:

* `displayName`, such as `Diarium` for `diarium`;
* `description`, a single line;
* `url`, an `http` or `https` address to read more at.

## Settings

A project's config, or a library caller, can give an extension settings: `["example", { "team": "a" }]`.
`parseSettings(value, { root, signal })` gets them as they were written, and returns what the other methods
then find in `context.settings`. Throw on anything it does not know, so that a typing error
is not taken for a setting. Without this method, settings for the extension are an error. Without settings, it is not
called and `context.settings` is `undefined`.

The config comes with the project and may be a stranger's. Refuse a path that leads outside the
project, also through a link, and never take a command to run from it.

## Validation rules

An extension can supply just `name` and `lintTasks()`. Select it alongside
a source. For example, a project can require two reviewers to link to the
same build in their checklists. That rule belongs to the project.
Only a source with `readSnapshot()` may add `lintSnapshot()`. A rule
that checks other sources uses `lintTasks()` instead.

`validate` and `lintProject()` read each source once, using `lintSnapshot()`
when present and `readSnapshot()` otherwise. Then every `lintTasks()` hook
receives a `ContributorContext` with the combined, frozen `tasks`, `items`
and `facts`. A source also gets its own validation `snapshot`. Use these
inputs. Starting another read from `root` can select different files or
see a newer version of the same ledger.

Return a `LintResult` with `errors`, `warnings`, `notices` and `fileCount`.
Count only additional files the rule read itself. A rule using only the
provided inputs returns zero. Cite the source in each message.
Use `incomplete` for checks you could not finish. An error or incomplete
check makes validation fail. Other rules still run.

The library function `lintTaskFiles(files)` checks parsed task files.
It does not load a project or run hooks. Use `lintProject(options)` to
invoke an extension’s `lintTasks(context)` rule.

Validation skips `contribute()`. Readiness, including `ready --strict`,
skips `lintTasks()`. Run `validate` to enforce project rules. Use `how` to
see which extensions supply validation.

## Information

Snapshots state, contributions relate, core computes. `contribute()` receives a frozen copy of all
tasks, items and facts that were stated, its own included, and returns any of:

* `messages`, plain text shown beside the answer;
* `reminders`, each with a file and line. The text view shows the first ten;
* `coverage`, in the same form as in a snapshot. Partial coverage is shown and makes `ready --strict`
  refuse, unless all the extension brings is evidence;
* `observations`, evidence that a task is further along than its status says. It needs `coverage`
  beside it, also when the list is empty, so that finding nothing is not taken for agreement.

Use `computeReady(tasks)` or `computeStats(tasks)` from `diarie` directly on the graph tasks in
`contribute()`. Both accept the read-only input. A ready task still refers to the same frozen
data, including its dependencies. Use `items` separately for checkboxes.

An extension with both hooks also receives its own frozen `snapshot` in the
`contribute()` context. This is the result of its `readSnapshot()` in the same project read.
Use `snapshot.metadata` for JSON data that belongs to that read, such as reminders from
the same listing as the tasks. Diarie copies these fields on receipt. Other extensions see
the combined facts but cannot read this metadata through their hooks. An extension that
only contributes has no snapshot.

Nothing it returns can change what is ready. Use the optional `how()` method to explain
the extension. Cite each example in a guidance limitation with
a nonempty file path and a line number starting at one. Use `additionalLocations` for the
count of further examples you left out.

If `how()` found that a selected input was left out or changed, set the
limitation’s `effect` to `omitted` or `changed` as in a snapshot diagnostic.
For example, point to the link that led to a missing file. Diarie puts
these limitations first within the extension. Leave `effect` out for context
such as prose outside the checklist or a file outside the selected scope.
A guidance hook need not run the source to look for problems. A snapshot
still reports its own coverage and diagnostics.

### Evidence

An observation with the role `evidence` is `about` the key of a declared task, and claims that
something `completes` it. Its location is a file, or a `revision` for what the project's history
says. A `revision` is a commit hash of 7 to 64 digits. Its `date` is the day it was said, in UTC. `merged` says whether it has reached the default branch.
Leave it out when that is not known, and say so in `messages` if it matters.

The extension says what it found and does not judge. Diarie compares it with the task, and shows
it under "Worth checking" when the task is still open and has not answered it. A task answers in
`answered`, a list where each entry is a revision of at least 7 characters or an address, and then
why the task is still open. A revision prefix must identify one distinct revision among the
claims about that task. When available, give the full revision so that an ambiguous answer can
be made more specific. An extension whose tasks have no place for that gives `reopened`, the day
the task was last opened again. For a task at a URL, `merged: false` keeps a claim out of
"Worth checking". An omitted `merged` leaves it visible. Report partial coverage if a needed
merge check could not be made. A checked checklist item `about` an open task is shown the same way. Evidence about a task that
nothing declares is an error in the extension. `diarie reconcile` compares the same evidence, and
adds the edit to make. The keys to use are in the `facts` it is given.

## Failures and time

Throw an `Error` with a useful message. If Diarie cannot read the rejection value, it
uses a fallback message. A failed contributor leaves other results available, a
failed rule makes validation incomplete, and a failed task read stops the command.

Every method receives an `AbortSignal` in its context and has 30 seconds, or the `timeout` that a
library caller sets. This deadline depends on the event loop. Synchronous work such as parsing
a large Markdown file can delay the timer. Pass the signal to file and network reads, check
`signal.throwIfAborted()` between files, and close connections and child processes on abort.
Propagate cancellation so a stopped read cannot look like a missing file or an empty result.

* A failing or timed-out **`parseSettings()`** stops selection with `ECONFIG`.
* A failing **`readSnapshot()`** ends the run. Unreadable is not empty. Throw
  an error with the code `ENOSOURCE` when there is nothing to read; anything else is `EREAD`. An
  answer of the wrong shape is `ECONFIG`.
* A failing **`contribute()`** is reported beside the answer, and exits 1. Its error may carry a
  `code` of its own, in capitals and starting with `E`. Without one it is `EEXTENSION`.
* If **`lintTasks()`** throws, times out or returns an invalid report, validation is incomplete.

## Checking an extension

`checkExtension(extension, { root })` from `diarie/extensions/testing` calls an extension against
a project it can read and returns what is wrong with it, as a list that is empty when nothing is.
It checks the shapes above, and that the extension:

* names dependencies using valid extension names and does not depend on
  itself, including through an alias such as `foo` and `diarie-foo`;
* gives the same answer twice for each of `readSnapshot()`, `lintSnapshot()`,
  `contribute()`, `how()` and `lintTasks()` that it implements;
* names existing files in snapshot facts and diagnostics, guidance and example
  locations, reminders, observations and validation excerpts. The checker resolves
  paths from the fixture root and reports missing files and directories by hook.
* states the same facts and coverage in `lintSnapshot()` as in `readSnapshot()`;
* contributes evidence only about tasks declared in the facts passed to `contribute()`;
* does not claim to have read all of a project that does not exist;
* finishes each of those hooks within the cancellation deadline when asked to stop.

For fixtures with known coverage, pass `expectedCoverage` in source order.
For example, `checkExtension(extension, { root, expectedCoverage: ['partial'] })`
catches a source that consistently reports a complete read of a truncated fixture.
For an unreadable fixture, assert that the read rejects. Use
`howProject({ root, coverage: true })` to compare live source coverage with
`loadProject()`. The live report combines all selected snapshots before
reporting `errors`, `warnings` and `excerpts` at the top level. These fields
are absent when empty. Validation-only advice stays in `validate`. Plain
`how` can answer without issuing remote requests.

It can be given `settings`, and `tasks`, `items` and `facts` to work with. Each omitted array
defaults to the projection of the extension's own snapshot, or an empty array if it has none. A check waits up to
`timeout` milliseconds for each ordinary call (default 30 seconds). The separate cancellation
checks allow `abortTimeout` milliseconds after an abort (default 5 seconds).
The built-in extensions and
`diarie-liggare` are held to this too.

## Package boundary

An extension package is named `diarie-<name>`, or `@scope/diarie`, and is selected by that
name. The built-in names `roadmap`, `diarium` and `hello-world` are distinct
from packages with a `diarie-` prefix. For example, an installed
`diarie-roadmap` must use its full name and may depend on `roadmap`.

An extension package must:

* import the public `diarie/extensions` contract and never import Diarie repository paths;
* have a default export whose `name` is the name it is selected by;
* be reachable through the `default` condition of its `exports`, since `import` alone is not found;
* declare every runtime dependency in its own package;
* keep routine reads read-only and put no write/sync action behind loading;
* provide its own package tests, declarations, README, and packed-package smoke test;
* report read failures with a machine-readable `ENOSOURCE` or `EREAD` code where
  applicable; malformed snapshots are reported as `ECONFIG`.

[`diarie-liggare`](../../packages/diarie-liggare/README.md) is the maintained
external-package example.

## Compatibility

Protocol 1 replaces the former `readSource() -> graph/checklist` shape. Project-level
`tasks`, `items`, `computeReady()`, and `computeStats()` remain projections over the
combined snapshots.
