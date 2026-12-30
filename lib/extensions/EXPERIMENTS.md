# Extension contract experiments

The normative protocol is documented in [CONTRACT.md](./CONTRACT.md).
These notes cover what we learned, when to publish an extension and
which ideas remain outside protocol 1.

## When to publish an extension

The [Git](../../packages/diarie-git/ROADMAP.md),
[GitHub](../../packages/diarie-github/ROADMAP.md) and
[Tangled](../../packages/diarie-tangled/ROADMAP.md) workspaces are private
experiments. Each can progress independently. The Liggare extension has
[separate release instructions](https://github.com/voxpelli/diarie/blob/main/CONTRIBUTING.md#publish-a-package).
The archive check in the release exercise stays a teaching example.

### Private experiment

Keep `private: true` while testing a specific question. For each trial,
record the project and revision, what the maintainer would have done with
their usual tools, what Diarie showed and what they actually did. Cite the
source and record misleading results too. A change to the shared contract
can be a useful outcome even if the package stays private.

### Public preview

Consider an npm prerelease under the `next` tag when the package roadmap
has evidence for each of its preview conditions. Before publishing, verify
all of the following.

* A fresh project outside the checkout can install the packed extension
  alongside a released version of Diarie. It uses public exports, passes
  `checkExtension()` and works through the library and CLI without a
  package-specific exception in core.
* The README and `diarie how` explain what the extension reads, any access
  it needs and what it can miss. We expect `how()` from extensions we
  publish. It remains optional in protocol 1.
* The extension is read-only and runs only when selected. Readers can
  distinguish a missing or partial source from an empty result. Removing
  the extension leaves the project's files, issues and workflow intact.
* The package has its own version and release path. Rehearse publishing
  just its tarball without releasing core or another extension.

### Supported extension

Move to regular releases under `latest` when maintainers keep using the
preview in real planning sessions, the useful cases and known failures
have regression tests, and someone commits to maintaining the integration
as Diarie and the source evolve.

### When to retire an experiment

Retire a reader if repeated comparisons show that the source's own tools
answer the same question just as well, or if upkeep outweighs the benefit.
Stop if the only way forward requires special treatment in core, background
sync or writes to project data.
Keep the useful fixtures and findings. Review any shared contract features
separately, since another extension may now rely on them.

## Authored Markdown metadata

Try optional namespaced IDs and explicit lifecycle metadata on Markdown checkboxes.
Keep unannotated checkboxes as observations. Compare an exact HTML comment with a visible
code span, and test title edits, moves, duplicate definitions, and explicit references.
Do not adopt a syntax that lets a renderer, heading, or file position silently become
durable identity.

## Lifecycle, ownership, and claims

Evaluate explicit pending, in-progress, deferred, failed, and cancelled state plus
separate assignee and claimant fields. Checked boxes remain the completion signal until
an experiment proves contradictory state is handled clearly. This is not part of the
protocol-1 observation role.

## Section rollups

`stats --sections` groups observations by file and heading path. Check that the
counts add up to the checklist totals and each link points to the first open
item in its group, or the first checked item if all are checked.
No heading declares a task. Parent totals and completion percentages would need a way
to express excluded prose, repeated headings and missing linked files.

## Shared scanner fixtures

Continue evaluating the proposed [Liggare shared fixtures](https://github.com/voxpelli/liggare-mcp/issues/41)
against JavaScript and Rust scanners. Fixtures should cover Unicode and CRLF spans,
condition evidence, metadata absence, duplicate native IDs, and source diagnostics while
keeping scanner records distinct from Diarie facts.

## Related notes

In [md-wiki-vec](https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L1427-L1430)
the open Mac check says what to run. The [release guide](https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/docs/NPM-RELEASE.md#L8-L26)
also asks for a Linux check, a record of the commit, platform and results,
and a separate consumer rehearsal. How would a reader find that guide?

We tried a contributor using the project's [BM25 scorer](https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/src/bm25.js)
with the checkbox title as the query. Among the 85 tracked Markdown files
under `docs/`, the guide ranked 24th. Adding the full heading path moved it
to 18th. Splitting at Markdown headings outside fences gave 1,181 sections.
“Rehearse without publishing” ranked 11th and 13th respectively. The top
three hits in each search missed it. All 38 open candidates stayed identical.

[Line 12 of the roadmap](https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L11-L14)
links straight to the guide. Follow that link. This trial used lexical
search alone. It says nothing about hybrid retrieval. Revisit an adapter
when a reader misses a necessary note that the roadmap does not link to.

## Evidence from Git

[`diarie-git`](../../packages/diarie-git/README.md) finds commits that say they complete a task
that is still open. It exists to test the contract with something that does not fit it: a commit
has no file or line, evidence is nothing but `about`, and a contributor had never stated facts.

What it changed in protocol 1:

* the `evidence` role and the `revision` location;
* `contribute()` gets all `facts`, since IDs are only unique as structured keys;
* partial evidence does not make `ready --strict` refuse, or every shallow CI clone would.

It has no entry in core and loads as any other package. On this repository's own history
(2026-12-29, 197 commits of a shallow clone) it matched five claims, all real.
One task, `diarie-rdr`, was still open. Its `answered` entry for `c2d9e77816`
explained the remaining check for mistyped fields. Once that check landed and
the task closed, it disappeared from the comparison, including with `--all`.

What it did not do is find the two tasks that prompted it. `diarie-mig` and `diarie-gig` were
finished without any commit saying so. It can only be as good as the habit of writing "Closes".

The [Git trial](../../packages/diarie-git/ROADMAP.md) tests whether the
claims help maintainers. If we retire the reader, check whether a second
extension uses `evidence` before proposing a change to the protocol.

## Which relationships help a reader?

* **Declared.** A link to a package roadmap gives a reader directions.
  [The root plan][lanes] explicitly says the package does not gate the release.
* **Observed.** An extension written against the installed package grouped
  open entries in different files by qualified issue reference. In four
  projects it found three groups, all in Diarie. The [Markdown][md] and
  [Liggare][lig] plans both cite issues 39, 40 and 41 but have different
  work to do. The extension skipped bare numbers. In ai-tickvm alone,
  65 distinct bare numbers appeared across files.
* **Suggested.** In pi-extensions, 106 of 350 open titles shared a code
  identifier with a commit message. Ten also named a file and line.
  Seven had a later matching change under that package. Six added a line
  with the identifier. Three pointed to a single commit.

Of the three, [staging][staging] now [logs the failure][log].
[Audit records][audit] cover [injections][injected] but still miss
[an early return][silent]. [The third request][quotes] asks for
documentation. [A new call site][call] cannot supply that.
The same search missed [a guard][guard] that
[the code already had][catch].

For now, keep the full citations in a helper and show a message.
The outside author used the source spans on checklist facts. The
first line alone often precedes the reference. Revisit a typed
contribution if two consumers need to filter or follow these groups.
Try two instances reading the same file before choosing a key.
A shared mention or a suggested commit cannot close a task.

[lanes]: https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md#L88-L91
[md]: https://github.com/voxpelli/diarie/blob/50fc1c1e069bae5adb231387cd706708c7a1a4b7/lib/extensions/roadmap/ROADMAP.md#L133-L140
[lig]: https://github.com/voxpelli/diarie/blob/50fc1c1e069bae5adb231387cd706708c7a1a4b7/packages/diarie-liggare/ROADMAP.md#L5-L22
[staging]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/ROADMAP.md#L189
[log]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/lib/session.js#L152-L167
[audit]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/ROADMAP.md#L531
[injected]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/scratchpad.js#L1654-L1687
[silent]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/scratchpad.js#L1561-L1564
[quotes]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-path-guard/ROADMAP.md#L143
[call]: https://github.com/voxpelli/pi-extensions/commit/9cb48aa0254eb412bf1d09933a5ddd5b64c979b1
[guard]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/ROADMAP.md#L194
[catch]: https://github.com/voxpelli/pi-extensions/blob/30e7e6b2a1fac3991636b8b4e3a3a2435c5e288f/extensions/pi-scratchpad/scratchpad.js#L1237-L1249

## Reconcile

`diarie reconcile` was tried on 200 commits of this repository before it was built. It would have
flagged one open task, `diarie-rdr`, for 63 commits, and rightly. Of ten tasks that were closed,
none had been claimed done before that, so it would not have found the forgotten ones. Matching any
mention of a task did worse, so only plain claims count.

On 2026-12-29 we ran `diarie reconcile --only github --only git --json` on
three full checkouts. All reported complete coverage and no disagreements.
In [liggare-mcp](https://github.com/voxpelli/liggare-mcp/commit/0f94630a562d4c99e76066720668d7f8db06ea44)
we found no issue-closing keywords in 177 commits. In [pi-extensions](https://github.com/voxpelli/pi-extensions/commit/c2b9ee85c8b1f05f331f2f5a12ddace000ff8d97)
(832 commits) and [md-wiki-vec](https://github.com/voxpelli/md-wiki-vec/commit/648c869410d3806e282e211d5e873b23d0a0d80c)
(1,534 commits), we checked explicit claims against [issue 9](https://github.com/voxpelli/pi-extensions/issues/9)
and [issue 721](https://github.com/voxpelli/md-wiki-vec/issues/721). Both were
already closed. No open issue in the three projects was marked reopened.
An empty report cannot distinguish a team that closes issues promptly from a
team whose commits never name an issue.

The most useful comparison here needed no Git extension. At
[81927ca](https://github.com/voxpelli/diarie/commit/81927ca0f33d4a7280f2ce02564a94b14f6165cb),
we marked just `diarie-cli` complete in a disposable copy. `ready --strict`
passed. `reconcile --only diarium` pointed out that its prerequisite
`diarie-rdr` was still pending. On the unchanged checkout with Git selected,
`ready` and `reconcile` both showed the same three open tasks with closing
commits. Only `reconcile --all` also showed why an earlier claim had been
answered.

The [md-wiki-vec roadmap](https://github.com/voxpelli/md-wiki-vec/blob/8119a4ef889afbb23037f4559e23bb92121dbd4b/ROADMAP.md)
also exposed a false positive. With only `roadmap` and `git` selected, reading
both sources used to count as agreement. None of the 38 open boxes had a
declared task identity to compare with a commit. Strict mode now exits 2.

Test graph consistency and Git evidence separately. The former may belong
in validation. Keep a separate command only if seeing the claims together
helps a reader decide what to edit.

## Issues from GitHub and Tangled

[`diarie-github`](../../packages/diarie-github/README.md) reads open issues as tasks. It is the
first extension on the network, and the second package without an entry in core.

What it changed in protocol 1: the `url` location, since an issue is in no file.

It strains the vision. An issue tracker is not a plain file you own. What keeps it inside is that
it only reads, stores nothing, and has to be asked for, in a flag or in the project's config. Caching,
writing back or reading it unasked would each cross that line.

On 2026-12-29, `diarie ready --only github` found just one issue here,
[Renovate’s Dependency Dashboard](https://github.com/voxpelli/diarie/issues/6).
In liggare-mcp it returned [scanner work](https://github.com/voxpelli/liggare-mcp/issues/39)
and [another dashboard](https://github.com/voxpelli/liggare-mcp/issues/1) in the same list.
An open issue with no known blockers tells us nothing about the maintainer’s intent.

Compare these results with a project’s own triage. If open issues belong among
candidates, preserve the blockers, sub-issues and source addresses in that trial.
Filtering by title or bot author would also hide useful automation.

[`diarie-tangled`](../../packages/diarie-tangled/README.md) does the same for Tangled, and turned
out simpler: no key, and two requests. It needed no change to the protocol, which is the best sign
so far that `url` locations and issue IDs fit more than GitHub.

The [GitHub trial](../../packages/diarie-github/ROADMAP.md) starts with
a triaged list. The [Tangled trial](../../packages/diarie-tangled/ROADMAP.md)
compares reminders with candidates when the source has no blocker data.

## Reopening criteria

Reopen a protocol addition only with a real fixture that shows a current workflow cannot
be represented, a migration path for existing providers, validation rules, and an explicit
statement of which vision invariant becomes stronger rather than weaker.
