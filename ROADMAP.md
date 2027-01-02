# Diarie roadmap

Can someone new to a repository find a useful next step, point to the source
and explain what still needs checking? They should be able to do that with
the files already there, before installing an extension or creating a task store.

Try [one release with two identical checkboxes](./examples/release/README.md).
Move the package plan out of reach, then bring it back. A missing file and
a completed review can give the same number of open items. What would let
you tell them apart? What would you still need to read before tagging?

Then [give the project its own rule](./examples/archive-check/README.md).
In our trial, the root plan named one build twice while the selected plans
named two different builds. A second read from the root passed the wrong
release. Checking the items already read pointed to both lines in the
selected plans. Comparing links still leaves the test results to the reviewers.

What if one result quotes a previous release? Both boxes can be checked
and both links can agree. In [the same trial](./test/extensions/roadmap/archive-check.spec.js)
the rule accepted a quote as the Mac result until the Markdown reader
preserved that context. The project can now require one direct result and
keep the old one beside it.

## Now — can a new reader explain the choice?

* [ ] Try the [shorter workflow](./skills/diarie/SKILL.md) with a maintainer.
  What does the next [md-wiki-vec][wiki] tag need? Remove the product roadmap
  in a copy. Can they identify the missing plan and explain whether it
  changes the release decision? Keep the [answers](#what-the-packed-cli-could-establish)
  out of the brief.
* [ ] Ask a Pocket Relay contributor to check the [pickup animation][pickup].
  Can they tell what already works and what still needs a device or a person?
  Try an extra link to the heading only if they miss the acceptance criteria.

Six independent agents tried five paired searches at [50fc1c1][trial].
One route added the packed CLI and the example skill to ordinary source
search. It took more shell calls on every assignment. Both routes found the
release gates, even in a second pair with a missing plan. Only the assisted
reader cited the broken link. Both routes distinguished section counts from
epics and found [Pocket Relay][relay] work in A10. These are agent trials.
We have yet to watch a maintainer make the decision.

The assisted reader's `.items[]?` query silently missed A10. The filtered
command called the list `items`, the unfiltered one `candidates`. Both now
use `items`. Replaying the query found [line 1953][pickup] in both results
and preserved every one of the 1,486 open boxes.

[trial]: https://github.com/voxpelli/diarie/commit/50fc1c1e069bae5adb231387cd706708c7a1a4b7

[pickup]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md#L1953-L1958

## Next — decisions from use

### Which signals deserve to change the answer?

* [ ] Compare the [GitHub](./packages/diarie-github/ROADMAP.md) and
  [Tangled](./packages/diarie-tangled/ROADMAP.md) trials. Can a reader tell
  which issues are open, which have no known blockers and which the
  maintainer has chosen to work on? Check whether the same distinction
  helps with Markdown checklists and due Liggare reminders.
* [ ] During the [Git trial](./packages/diarie-git/ROADMAP.md), compare
  `ready` with `reconcile` on a reopened issue or a task left open after a
  merge. Keep the separate command if it changes what someone decides to
  edit. [Graph consistency](./lib/extensions/EXPERIMENTS.md#reconcile)
  may belong in validation even if Git evidence proves useful.

### Can a reader tell what changed the answer?

* [ ] Try the [pull request preview](./CONTRIBUTING.md#preview-plan-changes)
  with a reviewer. Can they tell which task became ready when a dependency
  closed and which checkbox disappeared because a plan was unlinked?
  Compare their answer with the file diff alone.
* [ ] Report each missing roadmap once in [plain text](./lib/commands/how.js).
  Run `node cli.js how --coverage --root examples/release/package`. Keep the
  partial coverage status, the reason and the link at `ROADMAP.md:8` visible.
  Preserve the structured diagnostics in JSON.
* [ ] Keep quotation and strikethrough context in [completion claims](./lib/evidence.js).
  Give `reconcile` a checked item from an extension that sets `about`. Can a
  reader distinguish a quoted or crossed-out result from a current one in
  both text and JSON? Leave readiness unchanged.
* [ ] Clarify which task a missing endpoint blocks in the [extension contract](./lib/extensions/CONTRACT.md#facts).
  With an otherwise ready task A, compare `missing depends-on A` and
  `missing contains A`. Both fail validation. Only the missing parent holds
  A back.

### When do ordinary files need more structure?

* [ ] Try the [hauling handoff](./lib/extensions/roadmap/ROADMAP.md#can-a-message-cross-a-partition)
  with a roadmap author. A descriptive heading link survived one edit that
  redirected a numbered link. What change would make maintaining an ID
  worthwhile? Keep dependencies in the graph until a real workflow needs more.
* [ ] Find a decision that another record replaces in full. Ask a reader to
  trace the current rule. In [three partial revisions](./.diarium/decisions/diarie-dsv.md#revision-on-2026-12-30)
  marking the whole record superseded would discard a rule or evidence
  still in use. If a replacement link earns its place, test dangling links
  and cycles before relying on it.

The [Liggare roadmap](./packages/diarie-liggare/ROADMAP.md) tracks ledger coverage,
scanner reuse and reminders. The adapter can ship once Liggare and a
compatible Diarie version are available.
The three private experiments each have their own trials and share
[criteria for publication and retirement](./lib/extensions/EXPERIMENTS.md#when-to-publish-an-extension).

[apfs]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L1427

## Markdown controls

Each link pins the revision checked on 2026-12-29. Counts cover GitHub task-list
checkboxes in that file alone. Following links into other roadmaps can add more items.

| Roadmap                     | Total | Open | Checked |
| --------------------------- | ----: | ---: | ------: |
| [pi-extensions][pi]         |   114 |   81 |      33 |
| [pi-scratchpad][scratchpad] |   188 |   92 |      96 |
| [ai-tickvm][tickvm]         |   163 |  162 |       1 |
| [Pocket Relay][relay]       |   220 |  220 |       0 |
| [md-wiki-vec][wiki]         |    23 |    2 |      21 |

Running `diarie stats --only roadmap` at each project root follows local links.
At the same revisions, each linked file counted once and all links were readable.

| Project             | Files | Total | Open | Checked | Sections | With open items |
| ------------------- | ----: | ----: | ---: | ------: | -------: | --------------: |
| [pi-extensions][pi] |    17 |   648 |  350 |     298 |      111 |              85 |
| [ai-tickvm][tickvm] |    26 |  1492 | 1486 |       6 |      278 |             278 |
| [md-wiki-vec][wiki] |     3 |   199 |   38 |     161 |       32 |              12 |

Run `diarie stats --only roadmap --sections --json` to reproduce the last two columns.
Count distinct file and heading paths with boxes, then the subset with `open > 0`.
Each box contributes once. We checked every returned location against the source.
In ai-tickvm the section view at [50fc1c1][trial] took 79,918 bytes of JSON, down from 1,023,625 for
`ready --only roadmap --json`. All 278 sections still have open items. Deciding where
to start requires reading the project’s own priorities.

### Can a reader focus on one package?

Starting from [pi-scratchpad][scratchpad] followed a link back to the root
and read all 648 boxes. Using the package directory as the project root
instead left 188 boxes, but validation failed because the link led outside
the project. Pocket Relay and code-wiki-vec had the same problem.

With [`followLinks: false`](./lib/extensions/roadmap/README.md#limit-the-read-to-named-files)
and the package file selected, all three passed validation and strict
readiness. The library and CLI agreed on each section.

| Starting file                 | Following links | Selected file only | Open in that file |
| ----------------------------- | --------------: | -----------------: | ----------------: |
| [pi-scratchpad][scratchpad]   |             648 |                188 |                92 |
| [Pocket Relay][relay]         |             242 |                220 |               220 |
| [code-wiki-vec][wiki-package] |             176 |                 90 |                28 |

Adding an empty task store beside the selected [pi-scratchpad][scratchpad]
plan made `stats.total` fall from 188 to 0 at [50fc1c1][trial]. The field
had switched from counting boxes to counting graph tasks. Now
`checklist.total` stays at 188 and `checklist.open` at 92. Only `graph`
appears, with zero tasks. [The same test](./test/integrity.spec.js)
covers both the CLI and the library.

### What the packed CLI could establish

* **Pocket Relay.** “A welcoming place to glance” has 37 open boxes. The
  [first item][relay-context] starts at line 1768. Its measurements are in
  the list below it. The link to the motion direction is four lines above.
* **md-wiki-vec.** Of 38 open boxes, two are in the root. The [Mac check][apfs]
  gates the tag. The [other box][future] applies if a future API exposes
  `exportGraph`. The [release notes][release] require the packed consumer
  check, Linux and APFS on one candidate and a changelog review. The
  [maintainer’s table][scope] excludes the incubating package from that gate.
* **One requested edit.** In disposable Markdown-only and mixed projects,
  checking one item in a linked roadmap moved the section link to the next
  open item. Validation passed and the graph’s ready set stayed unchanged.

The md-wiki-vec [package roadmap][wiki-package] links to a [product roadmap][wiki-product].
Omitting the latter leaves 113 checkboxes, 30 open. A literal search for
`[ ]` in the same files also found 30. Diarie reports partial coverage,
cites the link on line 92 of the package roadmap and fails validation.
In contrast, an intentional root-only search finds two open boxes among
23 and succeeds. Check `searched.items` and `coverage` together in
`ready --filter pending --strict --json`.

In copies of the three projects we removed one linked plan at a time.
In `how --only roadmap` the first warning about the missing Pocket Relay
plan appeared on line 303 of 309. For pi-scratchpad it was line 160 of 166,
and for the md-wiki-vec product plan, line 44 of 48. Putting all limitations
first buried ai-tickvm’s first filename on line 282.
Putting only omitted inputs first brought each missing link
to line 9 and kept the first filename within 13 lines. The reports kept
all 272 cited locations. We still need to see what readers do with them.

This also tests what “complete” means. The pinned md-wiki-vec tree has 12 roadmap
files. Three are reachable by links. Eight more are in other packages and one is
vendored. [Line 1746][wiki-mention] mentions `packages/retrieval-core/ROADMAP.md`
in backticks. `how` cites that line on a full checkout. Naming the file alongside
the root increases the count to 242 boxes, 53 open. Including every roadmap by
filename would also pick up unrelated work from the vendor directory.

In [a wrapped command][wiki-interrupt], the second `<dir>` starts a line.
The parser reads lines 809–816 as HTML. `how` points to line 809,
where the title breaks off. The [smaller example](./test/extensions/roadmap/index.spec.js)
shows how moving the line break also recovers a nested checkbox.

[wiki-interrupt]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/docs/code-wiki-vec/ROADMAP.md#L806-L816

The pi-extensions roster and next steps also use prose and tables. ai-tickvm
links validation work to issues. md-wiki-vec uses milestone headings with
status markers and issue-linked prose, plus checkboxes for specific handoffs.
These examples support keeping open candidates distinct from verified readiness.

We checked plans from 21 other projects found through Grep.app. At the pinned
revisions, 17 paths still existed and one had moved. For those 18 reads,
Diarie and Pandoc agreed on 630 list checkboxes, 329 open. That agreement
leaves out [work expressed with other markers](./lib/extensions/roadmap/ROADMAP.md#what-has-shipped).
In ai-tickvm, `diarie how` labels 31 `[~]` entries “in progress” by default.
Can a reader distinguish that label from an active claim?
When a project uses [other filenames](./lib/extensions/roadmap/ROADMAP.md#other-filenames),
try the actual file before starting another plan.

The [roadmap guide](./brand/roadmaps.html) includes checkbox conventions.
It separates tool rules from local examples and counts distinct repositories
for each observation. In the next trial, ask a
reader to explain why an [open epic can have no open boxes](./lib/extensions/roadmap/ROADMAP.md#when-is-an-epic-done).
Can they find the project’s own test for closing it?

[pi]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/ROADMAP.md

[scratchpad]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/ROADMAP.md

[tickvm]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/ROADMAP.md

[relay]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md

[relay-context]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md#L1758-L1779

[wiki]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md

[release]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L11-L14

[scope]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L88-L91

[future]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L1438-L1439

[wiki-package]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/packages/code-wiki-vec/ROADMAP.md#L92

[wiki-mention]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L1746

[wiki-product]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/docs/code-wiki-vec/ROADMAP.md

## Starting with a checklist or a graph

A two-item release checklist kept its open Mac check and completed Linux
check after both bootstrap commands in separate copies. Neither touched
the Markdown. `init` added an empty graph. Trying the example in that file
gave one ready task and one waiting for it.

Importing the [Beads fixture](./test/fixtures/bd-export.jsonl) with
`--epic fx-epic=planning` gave 18 graph rows, 13 ready tasks and one
separate decision. The child in `planning` waited for `backlog/fx-blkr`.
A plain list of titles and checkboxes would lose that dependency, the parent
relationship, priorities, deferred and in-progress states and acceptance
criteria. The [archive](./README.md#migrate-a-beads-export-safely) preserved
the original assignee, creator, timestamps and closed history.

Keep both commands specific to Diarium. A roadmap already works on its own.
Moving an item into the graph should be a choice a writer makes when they
need an explicit relationship or state.

### Would one long task read better in its own file?

The [format decision][form] has twelve acceptance criteria. They account
for 90% of its prose by UTF-8 byte count, and criteria account for 67%
across the 83 tasks. Moving descriptions alone leaves most prose in YAML.

We tried a separate document with today’s reader. Moving all twelve checks
into it left one pointer in the task. Removing the document still gave
clean validation and the same 40 ready tasks. Keep the checks in the row
when a reviewer needs them. A link in a description is for people.

In a disposable reader, moving one task to Markdown with YAML frontmatter
kept both its dependencies and the tasks waiting for it, provided its
group name stayed the same. Renaming that group broke both ends. Splitting
all tasks preserved the 40 ready and 6 blocked IDs but moved 38 ready
items within their priority groups. Filename order replaced row order.

Including 16 decision records, the original plan took 17 file reads and
the split plan took 99. Reading, validating and computing readiness took
9–11 ms and 25–35 ms respectively. These are ranges of three run medians
on warm local storage with sequential reads. Readiness alone stayed below
0.06 ms. The format decision remains open. Ask a reviewer to find all
twelve checks and trace both dependencies after moving the task.

[form]: https://github.com/voxpelli/diarie/blob/36d5abce74ae5eafc5903f4303d0bdd6dec81942/.diarium/tasks/tasks-backlog.yml#L1958-L1988

## Working today

* [x] [Compare postponement in titles and headings](./lib/extensions/roadmap/ROADMAP.md#what-is-parked)
  with explicit graph states. Explain the scope of status and blocker queries.
  Report active claims with missing dates separately from stale claims.
* [x] Preserve source coverage, warnings and reasons for a strict refusal
  in filtered JSON. [Replay the handoff](./test/extensions/roadmap/handoff.spec.js)
  through the library and CLI. Both find the moved item. When the commits
  are recorded in prose, a reviewer still has to compare them.
* [x] [Compare search with a direct link](./lib/extensions/EXPERIMENTS.md#related-notes)
  for a release condition outside the checklist. The link won. Leave the
  md-wiki-vec adapter out until a reader needs an unlinked note.
* [x] Prototype one agent skill that uses `how` for project details. Exercise the
  read, edit and verify steps in a plain and a mixed project.
* [x] [Compare both bootstrap paths](#starting-with-a-checklist-or-a-graph)
  with an existing roadmap. Check the example and the graph a redo leaves behind.
* [x] Preserve the Beads export and report which fields and edges the live graph omits.
* [x] Make input errors and store guards consistent for callers and commands.
* [x] Catch [unknown task fields](./lib/extensions/diarium/README.md#task-fields)
  and reject a strict readiness check when a dependency field is misspelled.
* [x] Read Markdown and YAML through one project API for ready, stats and validate.
* [x] Load extensions in the library and show Liggare reminders with sources.
* [x] Load Markdown through a source extension and allow due Liggare TODOs in the same checklist.
* [x] Load the YAML graph through a source extension alongside checklists.
* [x] Let a project [check the selected archive links](./examples/archive-check/README.md)
  with a validation rule alone. Verify that changing a verdict on identical
  inputs fails the extension checks.
* [x] Group Markdown checklist items by source file and heading path in the CLI.
* [x] Check Diarie, pi-extensions, ai-tickvm and md-wiki-vec against their actual roadmaps.
* [x] Keep protocol `FactKey` identity structured while preserving `namespace/id`
  display, and report display collisions instead of merging distinct keys.
* [x] Use one extension contract for sources, contributions and validation rules.
  Let projects combine them through configuration.
* [x] Resolve selected extension packages, check their answers and freeze the facts
  passed to contributors. Give each hook a deadline.
* [x] Compare tasks and evidence from one loaded project in the library and CLI, including gaps in either.
* [x] Explain the active setup and cite Markdown coverage gaps with `diarie how`.
* [x] Follow links from the root roadmap to nested `ROADMAP.md` files. Visit
  each file once in link order, preserve file and line, and report missing
  linked roadmaps. The Liggare roadmap is the first integration test.
* [x] Count open and checked items by heading path and link to the first open
  item in each group with `stats --sections`.

## What would justify more?

Keep one usage skill until a reader needs a separate schema reference. Add
filtering or new JSON views only for a task the existing views cannot answer.
A heading organises items. A link leads to another file. Neither declares a
dependency or certifies completion.

Stay on `0.x` while the public surface is changing. Announce breaking changes.
Look for organic installs and issues filed by people outside the first projects
before calling the result `1.0.0`.

The [vision](./VISION.md) rules out a Diarie-owned database, daemon, sync protocol,
Git hooks, routine write commands and a web dashboard. Test that promise by
removing Diarie. The project should still be able to plan, edit and review its work.
