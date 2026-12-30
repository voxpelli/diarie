# Markdown workflow research

These are candidates for experiments. Ordinary Markdown remains usable with
the checklist reader. The examples below illustrate proposed semantics.

## Where does the project track work?

One reader caught the [exception in a package table][table]. The reader
using Diarie missed it. The [file linked there][extra] says it tracks
the package and has one open box. In four projects we found 655 local
Markdown links across 49 roadmaps. Three table columns contained
roadmap links. Just one also listed a differently named Markdown file.

`how` now cites that row. The root still selects 17 files, with 350 of
648 boxes open. Naming both files gives 351 of 649. The next test is
whether a reader spots that choice without being told to look for it.
If the hint mainly turns up unrelated reading, drop the heuristic.

[table]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/ROADMAP.md#L14
[extra]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-extension-creator/MAINTENANCE.md#L97-L101

### Other filenames

[GRDB.swift][grdb] has 78 open boxes in `TODO.md`. [ChatTTS][chat] has
three in its README, only two of them under Roadmap. [Taro UI][taro] has
a root roadmap at version 3 and a `PLANS.md` still tracking version 2.
Name the document and check the heading. Loading every plausible name
would mix today's work with old plans and templates.

[grdb]: https://github.com/groue/GRDB.swift/blob/ba709ef3c4976c5bde0eea7e997d6a7e31ac1c8d/TODO.md
[chat]: https://github.com/2noise/ChatTTS/blob/77b89ee281cd479f5b1a787ada330dc975ca1f2a/README.md#L29-L53
[taro]: https://github.com/jd-opensource/taro-ui/blob/d0653307e44015ebf6de382f0a31dab4c9756e15/PLANS.md#L40-L46

### Is “Next” ready?

[Stisla][action] directs the reader to take the first item under “Next”.
[Echo][proposal] uses the same heading for ideas that still need agreement.
[Gunicorn][started] includes work that has already started.
[JupyterHub][soon] says when a proposal moves from “Soon” to “Now”.

Only Stisla had list checkboxes in the files we read. Keep the heading
path with a candidate and the rule in its original context. The next
reader trial should check whether someone can find the rule and choose
between starting, discussing and checking for work in progress.

[action]: https://github.com/stisla/stisla/blob/1b2d21233eb04fd4da745abefd510ab012f49f5f/ROADMAP.md#L17-L25
[proposal]: https://github.com/labstack/echo/blob/207d69645f7c30977d507021d4cf68d604fdaca1/ROADMAP.md#L21-L43
[started]: https://github.com/benoitc/gunicorn/blob/5ced50eedef45f46fa77702f6a6c5e3272bb9278/docs/content/roadmap.md#L33-L40
[soon]: https://github.com/jupyterhub/jupyterhub/blob/259db93aa4baa1eeaa10ee2eabe6bb151c5938f1/docs/source/contributing/roadmap.md#L65-L79

## Authored IDs and state

* [x] Compare an HTML comment and a visible code span on a copy of a project plan.
* [x] Move and rename both ends. Test a duplicate, a missing definition
  and an example that looks like a definition.
* [ ] Before adopting either syntax, find an author who needs to move a
  reference between files and cannot use a descriptive link. Ask them to
  quote the marker in a real checkbox and to resolve a copied definition.
  Test a package-only selection before treating an absent target as an error.
* [x] Compare [local labels](./README.md) with actual
  uses of `[~]`. Keep the author's mark and the source of the reading.
* [ ] Try two linked plans with different legends. Can a reader spot
  the conflict with one shared label? Test a file-specific setting only
  if separate reads prove awkward.
* [ ] Keep assignment distinct from claiming. An assignee can own pending work.
  An active claim carries lifecycle state and can have a claimant and timestamp.

```md
- [ ] Rotate signing keys <!-- diarie id=release/rotate-keys state=pending assignee=daisy -->
```

### What has shipped?

[Elsa][elsa] has 23 open boxes and another 23 entries marked `[~]`.
The first of those describes a released editor with documentation and
browser validation still to do. In [Stisla][stisla] the same mark means
in progress. In [TornadoVM][cu] it also appears in a table. Six checked
list items sit alongside 24 table rows marked `[ ]` for planned work.

Five linked plans in ai-tickvm have 31 entries marked `[~]`. One
[snapshot format][format] is done while a manifest is still missing.
“Partial” describes that split. “In progress” could suggest someone is
working on the manifest. Even a project's own key can mislead. One
[Stisla row][dropped] says DROPPED after the mark.

The [marker labels](./README.md) keep both the symbol and the reading.
Only `[~]` has a default. For `[-]` alone we found [partial][mastra],
[deferred][ebe] and [in progress][claws]. A label has no say in readiness.

[format]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/ROADMAP.md#L749-L752
[dropped]: https://github.com/stisla/stisla/blob/1b2d21233eb04fd4da745abefd510ab012f49f5f/ROADMAP.md#L431-L434
[mastra]: https://github.com/mastra-ai/mastra-code-ui/blob/c254853f6c6e52f78b22ca056e733a07e113ebf8/ROADMAP.md#L6
[ebe]: https://github.com/cjtrowbridge/ebe-boilerplate/blob/9b692fa3ad6ffb95aecd0df26c6d7a434717f8aa/ROADMAP.md#L5
[claws]: https://github.com/thClaws/thClaws/blob/fbb282e3a1aad900d575766990692b91d87b1317/thclaws-technical-manual/todo.md#L81-L83

[elsa]: https://github.com/elsa-workflows/elsa-core/blob/5061966b124117641086b7a1a871bc6d21ab9508/ROADMAP.md#L18-L31
[stisla]: https://github.com/stisla/stisla/blob/1b2d21233eb04fd4da745abefd510ab012f49f5f/ROADMAP.md#L25
[cu]: https://github.com/beehive-lab/TornadoVM/blob/2eee6c2620479e7c1218cb1cc590042539a5ec25/tornado-native-libs/tornado-cudnn/ROADMAP.md#L7-L139

### What is parked?

In Rabblelight, the [author’s rule][rule] gives “Parked.” at the start
of [a box][park] a specific meaning. In Pocket Relay, a [parked drive][drive]
draws no power. Which one would a search for deferred work turn up?

We tried three readings of the 1,486 open boxes in ai-tickvm. Looking for
“deferred”, “postponed” or “parked” as whole words in titles found 37,
including both examples. Looking in heading paths found none. Restricting
the match to titles beginning with “Parked.” or “Postponed:” found 11.
All three searches ignored case. The next [Pocket Relay box][future]
sets a date without using any of those words.

[One postponed check][poisoning] is about `@fast-check/poisoning`.
Its reviewer depends on which change triggers the work. Matching a name
after `@` would have assigned the check to a package scope.

Keep the phrases and conditions visible. `ready --filter pending` can
locate all these boxes. `ready --filter deferred` explains why only a
graph row can match. For the next trial, ask the reviewer to take the
postponed check, then hand it to someone else. Can the next reader tell
who agreed to act, what changed and whether the trigger fired?

[rule]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/rabblelight-client/ROADMAP.md#L14-L17

[park]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/rabblelight-client/ROADMAP.md#L308-L310

[drive]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md#L143-L145

[future]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md#L146-L148

[poisoning]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/ROADMAP.md#L672-L676

### Can a message cross a partition?

[Neonhold’s proposed experiment][mail] needs firmware and M4 hauling.
[The root][m4] and [the game][game] both list “hauling”. Among 1,492
checkboxes, eight titles appeared more than once. Nothing in that wording says
which result to record or whether a single trip satisfies both.

We tried linking to the sixth “Neonhold” heading. In a copy of the root
plan, adding another such heading at the top redirected `#neonhold-5`
from M4 (original line 1274) to M1 (1227) with no broken link.
We used `github-slugger` locally. Linking to the descriptive M4 heading
survived the insertion. All 19 relative links to roadmap headings in
the [three controls](https://github.com/voxpelli/diarie/blob/961865a59e7de8cfc77fae0d5aa86b5a7a1787df/ROADMAP.md#markdown-controls) resolved in
this local check. Start there when the reader needs directions.

We also tried an explicit pair in a small Markdown copy. These are
experimental spellings. Neither changes how Diarie reads the boxes.

```md
* [ ] Carry cargo between regions. <!-- diarie id=neonhold/hauling -->
* [ ] Deliver a message. <!-- diarie ref=neonhold/hauling -->
```

Changing both suffixes to code spans such as `diarie id=neonhold/hauling`
kept the ID visible. We matched only the final inline node of the first
paragraph. Both forms survived moving and renaming both boxes. A copy
gave two possible definitions. Selecting only the referring file gave
none. Neither case justified choosing a target. A fenced example was
harmless, but a checkbox explaining the syntax could still match.

In Diarium, moving hauling to a new file group required updating a
dependency. Validation caught the stale reference. After the repair,
completing hauling still left delivery blocked on firmware. That second
prerequisite is why a reference alone cannot establish readiness.

[mail]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/neonhold/ROADMAP.md#L2371-L2384

[m4]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/ROADMAP.md#L1265-L1281

[game]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/neonhold/ROADMAP.md#L1929-L1940

## Epics from headings and roadmaps

* [x] Separate the choice of which files to read from the links people
  maintain for navigation. [Limit the scope](./README.md#limit-the-read-to-named-files)
  when a package links back to a monorepo.
* [x] Count open and checked items by file and heading path in `stats --sections`
  without certifying completion from an empty or partially covered section.
* [ ] Try an explicitly declared epic on a heading. Use its ID for containment
  across files. Keep ordinary heading categories and navigation links useful.
  Resolve explicit parents within the selected sources and check for cycles.
* [ ] Test shared sub-roadmaps, circular navigation, duplicate heading titles,
  and moving or renaming an epic without changing its ID.

```md
## Key rotation <!-- diarie id=rotation kind=epic -->

[Signer work](signer/ROADMAP.md)
```

The child can declare its relationship on its own heading.

```md
# Signer work <!-- diarie id=signer kind=epic parent=rotation -->
```

The parent roadmap link and the explicit containment edge have separate roles.
The md-wiki-vec control links to a package roadmap that does not gate the parent
release. Links can also lead back to the original roadmap.
See the [md-wiki-vec release lanes](https://github.com/voxpelli/md-wiki-vec/blob/fc0f1132fb149cc5411407495c7cac1102b27545/ROADMAP.md#L87)
and the [code-wiki-vec roadmap](https://github.com/voxpelli/md-wiki-vec/blob/fc0f1132fb149cc5411407495c7cac1102b27545/docs/code-wiki-vec/ROADMAP.md#L1436).

### When is an epic done?

In [atgc][plan] a script builds the register. A file per epic carries
an ID, a status, dependencies and an exit criterion. Its name stays
the same even when the file moves into the archive.

We read the 37 epic files explicitly. Of 584 boxes, 44 were open.
Six [shipped epics][loose] had seven unchecked boxes between them.
The [website epic][site] was open with all twelve checked.
The [project’s own check][archive] requires every box to be checked
only when the file enters the archive.

Treating every epic as a graph task added a third blocker to the two
the authors declared. [Stacks][stacks] is open and depends on another
open epic. Nine epics looked like they needed attention because the graph
had no children for them. Eight still had unchecked boxes.

Keeping the original states in snapshot metadata let a contribution
show them beside the checklists. A `lintTasks()` rule caught a reopened
box in a copy of an archived file. Neither changed any candidate.
Before adding a general epic mapping, try moving an epic into the archive
and back. What needs to follow the ID, and who can declare it closed?

[plan]: https://tangled.org/permadeath.com/atgc/blob/ea0abd6930abd34022987276735135e73ba57953/plan/README.md#L30-L91
[loose]: https://tangled.org/permadeath.com/atgc/blob/ea0abd6930abd34022987276735135e73ba57953/plan/README.md#L126-L139
[site]: https://tangled.org/permadeath.com/atgc/blob/ea0abd6930abd34022987276735135e73ba57953/plan/www.md#L1-L13
[archive]: https://tangled.org/permadeath.com/atgc/blob/ea0abd6930abd34022987276735135e73ba57953/scripts/check-plan.py#L266-L277
[stacks]: https://tangled.org/permadeath.com/atgc/blob/ea0abd6930abd34022987276735135e73ba57953/plan/stacks.md#L1-L9

## Shared extraction and validation

* [ ] Explore an observation contract with Liggare’s proposed
  [JavaScript scanner](https://github.com/voxpelli/liggare-mcp/issues/39),
  [Rust scanner](https://github.com/voxpelli/liggare-mcp/issues/40), and
  [shared conformance fixtures](https://github.com/voxpelli/liggare-mcp/issues/41).
  A useful shared seam would carry raw text, source spans with explicit units,
  condition evidence, diagnostics, and optional metadata from the authoring
  adapter. Scan fixtures can share expected records while using different
  syntax for code TODOs and Markdown checkboxes.
* [ ] Test Unicode and CRLF spans, ordinary mentions and issue references,
  metadata absence, and authored IDs across edits. Keep fixture case IDs,
  provider provenance and authored work IDs distinct.
* [x] [Check the combined graph](../CONTRACT.md#diagnostics-and-coverage)
  when one extension states a relationship between tasks from another.
  Diarium can report its own errors. A cycle that needs both sources must
  still name the relation that closes it. A checkbox referring to a task
  remains an observation.

Liggare’s legacy `@assignee` sub-tag is an observed author annotation.
`TODO(scope):` describes a subject, while package ownership identifies the
manifest used for expiry evidence. The open [scanner PR](https://github.com/voxpelli/liggare-mcp/pull/8)
drops free-text assignee extraction. Use explicit authored metadata for any
assignment experiment and keep assumptions about assignment out of the
current Liggare adapter.
