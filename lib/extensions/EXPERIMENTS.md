# Extension contract experiments

The normative protocol is documented in [CONTRACT.md](./CONTRACT.md). This file tracks
ideas that are deliberately outside protocol 1.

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

## Evidence from Git

[`diarie-git`](../../packages/diarie-git/README.md) finds commits that say they complete a task
that is still open. It exists to test the contract with something that does not fit it: a commit
has no file or line, evidence is nothing but `about`, and a contributor had never stated facts.

What it changed in protocol 1:

* the `evidence` role and the `revision` location;
* `contribute()` gets all `facts`, since IDs are only unique as structured keys;
* partial evidence does not make `ready --strict` refuse, or every shallow CI clone would.

It has no entry in core and loads as any other package. On this repository's own history
(2026-12-29, 197 commits of a shallow clone) it matched five claims, all real. One of those tasks
is still open, `diarie-rdr`. Its `answered` entry for `c2d9e77816` now explains what is left.
Run `diarie reconcile --extension git --all` to see the settled claim.

What it did not do is find the two tasks that prompted it. `diarie-mig` and `diarie-gig` were
finished without any commit saying so. It can only be as good as the habit of writing "Closes".

Delete it, and the role with it, if it comes to need an exception in core, if most of what it
shows turns out to be wrong, or if no second extension has a use for evidence.

## Reconcile

`diarie reconcile` was tried on 200 commits of this repository before it was built. It would have
flagged one open task, `diarie-rdr`, for 63 commits, and rightly. Of ten tasks that were closed,
none had been claimed done before that, so it would not have found the forgotten ones. Matching any
mention of a task did worse, so only plain claims count.

One case proves little. Remove the command if `ready` turns out to have shown everything it did, or
if answers turn out to be written only to silence it.
The first version took any later update as an answer, which a typo fix or a comment could give. Reopened and reverted work needs a new
kind of claim, and waits for a real case.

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

Delete either if it needs an exception in core, or if the site's own list turns out to be enough.

## Reopening criteria

Reopen a protocol addition only with a real fixture that shows a current workflow cannot
be represented, a migration path for existing providers, validation rules, and an explicit
statement of which vision invariant becomes stronger rather than weaker.
