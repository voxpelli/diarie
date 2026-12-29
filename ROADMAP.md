# Diarie roadmap

## Now — use an existing roadmap

Try the same library and CLI against a plain Markdown project and an explicit
dependency graph. A project with a ROADMAP.md should need no setup.

* [x] Preserve authored fields during Beads migration and report any loss.
* [x] Make input errors and store guards consistent for callers and commands.
* [x] Read Markdown and YAML through one project API for ready, stats and validate.
* [x] Load extensions in the library and show due Liggare reminders with sources.
* [x] Load Markdown through a source extension and allow due Liggare TODOs in the same checklist.
* [x] Load the YAML graph through a source extension alongside checklists.
* [x] Allow source and contribution extensions to supply lint diagnostics.
* [x] Group Markdown checklist items by source file and heading path in the CLI.
* [x] Check Diarie, pi-extensions, ai-tickvm and md-wiki-vec against their actual roadmaps.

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

| Project             | Files | Total | Open | Checked |
| ------------------- | ----: | ----: | ---: | ------: |
| [pi-extensions][pi] |    17 |   648 |  350 |     298 |
| [ai-tickvm][tickvm] |    26 |  1492 | 1486 |       6 |
| [md-wiki-vec][wiki] |     3 |   199 |   38 |     161 |

The md-wiki-vec [package roadmap][wiki-package] links to a [product roadmap][wiki-product].
Omitting the latter leaves 113 checkboxes. Diarie reports partial coverage, cites the
link on line 92 of the package roadmap and fails validation.

The pi-extensions roster and next steps also use prose and tables. ai-tickvm
links validation work to issues. md-wiki-vec uses milestone headings with
status markers and issue-linked prose, plus checkboxes for specific handoffs.
Its two open checkboxes are a Mac/APFS verification and a guard for a possible
future API. Both need their heading and source context to be understood.
These examples support keeping open candidates distinct from verified readiness.

[pi]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/ROADMAP.md

[scratchpad]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/ROADMAP.md

[tickvm]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/ROADMAP.md

[relay]: https://github.com/voxpelli/ai-tickvm/blob/df6e25d18ebaf63d388053cad267338be8da7eb5/games/pocket-relay/ROADMAP.md

[wiki]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md

[wiki-package]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/packages/code-wiki-vec/ROADMAP.md#L92

[wiki-product]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/docs/code-wiki-vec/ROADMAP.md

## Next — decisions to make from use

* Explore [authored IDs, lifecycle state, ownership and epics](./lib/extensions/roadmap/ROADMAP.md).
* Try the [extension contract experiments](./lib/extensions/EXPERIMENTS.md) on real mixed fixtures.
* [x] Keep protocol `FactKey` identity structured while preserving `namespace/id`
  display, and report display collisions instead of merging distinct keys.
* [x] Have one kind of extension, with settings in the config, that states tasks, adds information or both.
* [x] Load any installed `diarie-*` package as an extension, and check, freeze and time-limit
  what it does.
* [x] Compare tasks and evidence from one loaded project in the library and CLI, including gaps in either.
* [ ] Find out whether [evidence from Git](./packages/diarie-git/README.md) and
  issues from [GitHub](./packages/diarie-github/README.md) and
  [Tangled](./packages/diarie-tangled/README.md) earn their place.
* [ ] Decide whether init and migrate still need a separate YAML store.
* [ ] Test whether related notes from md-wiki-vec help explain work.
* [x] Explain the active setup and cite Markdown coverage gaps with `diarie how`.
* [ ] Teach the agent usage skill how to inspect work, edit the source and verify the result.

## Linked roadmaps

* [Liggare extension roadmap](./packages/diarie-liggare/ROADMAP.md)

* [x] Follow links from the root roadmap to nested `ROADMAP.md` files. Visit
  each file once in link order, preserve file and line, and report missing
  linked roadmaps. The Liggare roadmap above is the first integration test.

## The road to 1.0.0

`1.0.0` is a maturity claim, not a version bump on a timer: it is reached when diarie has proven generic
beyond its first projects — organic installs, and issues filed by people other than its author. Until then
it stays `0.x` with honest semver: the surface can still move, and breaking changes are allowed and
announced.

## Near — small and decided

* **Reconcile the `decision` lifecycle vocabulary.** A decision in force is `pending` today, but there is
  no honest status for _superseded / reversed_ among the six. Pick one deliberately — a `superseded_by:`
  field (which keeps the status enum clean) or a mapped status — rather than reintroducing the `open` /
  `closed` scheme the tracker does not have.

## Later — open questions, not commitments

Ideas that fit the vision but are not scheduled. diarie's default answer to _"should it also do X"_ is no,
so this list stays short on purpose.

* A separate schema/reference companion (types, enums, `validate` semantics), if the single usage skill
  proves too broad for one audience to hold.
* Richer `ready` filtering or additional `--json` shapes, if real use demands them.

## The refusals

The non-goals are the roadmap's spine, and they are identity, not backlog: diarie will not grow a daemon, a
database, a sync protocol, git hooks, a CRUD write layer, or a web dashboard. Each is firm but carries a
named revival trigger rather than being permanent by temperament — the discipline, and the reasons, live in
[VISION.md](./VISION.md). Leaving must always be free: uninstall diarie and your backlog is still there, in
files you own.
