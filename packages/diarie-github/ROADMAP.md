# GitHub extension roadmap

Which open issues would a maintainer actually pick up alongside the roadmap?

This is a private experiment. Diarie's only ready GitHub issue in the
[first trial](../../lib/extensions/EXPERIMENTS.md#issues-from-github-and-tangled)
was [Renovate's dashboard](https://github.com/voxpelli/diarie/issues/6).
A project may want that dashboard in view while reserving its work list
for issues it has triaged.

## Evidence for a public preview

* [ ] Ask a maintainer to pick the next issues before seeing Diarie's list.
  Reproduce that selection from a convention they already use, such as a
  label or milestone. Keep a useful automated issue in the comparison.
  Record what the reader includes or misses and why.
* [ ] Follow a real blocker across repositories, an open sub-issue and a
  reopened issue. Check the source links against GitHub. Verify that a
  missing dependency or incomplete history leaves a visible gap and that
  a reopened issue can explain an earlier closing commit.
* [ ] Record a decision the combined view changes. For example, did an
  issue blocking a planned release lead someone to pick a different
  roadmap item? Compare with the maintainer's usual GitHub view.

## When to stop

Retire the reader if the maintainer's saved view answers the same questions
or if reproducing their choices requires a second triage system. A title
or bot account alone cannot tell us whether an issue matters.

The [shared publication criteria](../../lib/extensions/EXPERIMENTS.md#when-to-publish-an-extension)
also apply to this reader.
