# Git extension roadmap

Can a commit help someone spot a task they forgot to update?

This is a private experiment. In Diarie, one task stayed open for 63
commits after a completion claim. Its author had recorded the remaining
work. The [next three projects](../../lib/extensions/EXPERIMENTS.md#reconcile)
yielded no outstanding claims. An empty report can also mean that commits
rarely name tasks.

## Evidence for a public preview

* [ ] Find a genuine discrepancy in each of two independent projects that
  routinely name tasks in commits. Link the explicit claim and the open
  record. Check whether a revert, a reopening or unfinished work explains it.
* [ ] Confirm with a maintainer that seeing a claim led them to correct
  a record or investigate missing work they would otherwise have missed.
  Confirm they kept the reader enabled for a later review and record
  how many suggestions they dismissed.
* [ ] Replay those cases with an unmerged change, a reverted commit and a
  shallow clone. Can a reader tell which claims still need checking and
  where the comparison is incomplete? A claim alone must never close a
  task or change readiness.

## When to stop

Retire the reader if most flags are misleading or repeated reviews turn
up nothing the maintainers would act on. Keep the comparison limited to
explicit claims. Of [three commits suggested by matching identifiers](../../lib/extensions/EXPERIMENTS.md#which-relationships-help-a-reader),
only one addressed the full request.

The [shared publication criteria](../../lib/extensions/EXPERIMENTS.md#when-to-publish-an-extension)
apply independently of the decision to keep the `reconcile` command.
