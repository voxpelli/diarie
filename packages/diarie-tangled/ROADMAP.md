# Tangled extension roadmap

Would a maintainer choose different work after seeing Tangled issues
beside a local roadmap?

This is a private experiment. Diarie had no open Tangled issues in the
first trial. The [reader](./README.md) treats each open issue as pending.
Tangled supplies no dependency graph, and the reader cannot tell when a
maintainer has reopened an issue.

## Evidence for a public preview

* [ ] Follow one active Tangled project through at least two planning
  sessions. Record why the maintainer returned to the combined view and
  a decision they would have missed with the issue list alone.
* [ ] Show the same issues as reminders and as open candidates. Include
  an issue waiting on other work and a reopened issue with an old closing
  commit. Check that the maintainer can tell what remains unknown and
  that an issue without dependency data never implies approval to start.
* [ ] Verify which hosting server (knot) an unfamiliar checkout can
  contact. Cover a public hostname that resolves to a private address.
  The reader must refuse unexpected local or private destinations and
  explain why it could not read the issues.

## When to stop

Retire the reader if maintainers prefer the Tangled list alone, if neither
presentation helps them choose work, or if safe discovery requires
maintaining a separate copy of the issue tracker.

The [shared publication criteria](../../lib/extensions/EXPERIMENTS.md#when-to-publish-an-extension)
also apply to this reader.
