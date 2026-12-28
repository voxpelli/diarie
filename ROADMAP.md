# Diarie roadmap

## Now — use an existing roadmap

Try the same library and CLI against a plain Markdown project and an explicit
dependency graph. A project with a ROADMAP.md should need no setup.

- [x] Preserve authored fields during Beads migration and report any loss.
- [ ] Make input errors and store guards consistent for callers and commands.
- [ ] Read Markdown and YAML through one project API for ready, stats and validate.
- [ ] Load extensions in the library and show due Liggare reminders with sources.
- [ ] Check Diarie, pi-extensions, ai-tickvm and md-wiki-vec against their actual roadmaps.

## Next — decisions to make from use

- [ ] Try explicit identifiers and dependencies on real roadmaps before choosing syntax.
- [ ] Decide whether init and migrate still need a separate YAML store.
- [ ] Test whether related notes from md-wiki-vec help explain work.
- [ ] Teach the agent usage skill how to inspect work, edit the source and verify the result.

## The road to 1.0.0

`1.0.0` is a maturity claim, not a version bump on a timer: it is reached when diarie has proven generic
beyond its first projects — organic installs, and issues filed by people other than its author. Until then
it stays `0.x` with honest semver: the surface can still move, and breaking changes are allowed and
announced.

## Near — small and decided

- **Reconcile the `decision` lifecycle vocabulary.** A decision in force is `pending` today, but there is
  no honest status for *superseded / reversed* among the six. Pick one deliberately — a `superseded_by:`
  field (which keeps the status enum clean) or a mapped status — rather than reintroducing the `open` /
  `closed` scheme the tracker does not have.

## Later — open questions, not commitments

Ideas that fit the vision but are not scheduled. diarie's default answer to *"should it also do X"* is no,
so this list stays short on purpose.

- A separate schema/reference companion (types, enums, `validate` semantics), if the single usage skill
  proves too broad for one audience to hold.
- Richer `ready` filtering or additional `--json` shapes, if real use demands them.

## The refusals

The non-goals are the roadmap's spine, and they are identity, not backlog: diarie will not grow a daemon, a
database, a sync protocol, git hooks, a CRUD write layer, or a web dashboard. Each is firm but carries a
named revival trigger rather than being permanent by temperament — the discipline, and the reasons, live in
[VISION.md](./VISION.md). Leaving must always be free: uninstall diarie and your backlog is still there, in
files you own.
