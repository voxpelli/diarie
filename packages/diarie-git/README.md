# Diarie Git extension

An experiment, not published. Finds commits that say they complete a task that is still open.

```sh
diarie ready --extension git
diarie reconcile --extension git
```

```text
Worth checking (1)
  backlog/diarie-xyz is pending, but git c2d9e7721a (2026-08-04) says it is done: fix(store): report dropped fields
  To see what to edit, run `diarie reconcile`.
```

It reads "Closes", "Fixes" and "Completes" followed by one or more task IDs, anywhere in a commit
message. An ID is the short one or `namespace/id`. A short ID that two trackers share is
reported, not guessed.

When another extension has the issues, such as [`diarie-github`](../diarie-github/README.md) or
[`diarie-tangled`](../diarie-tangled/README.md), it also reads
"Fixes #12", "Fixes owner/repo#12" and the address of an issue, with any of the words that GitHub
understands: close, fix and resolve, in each of their forms.

A commit message is a claim, so this is only ever a hint. It never changes what is ready, what
`ready --strict` refuses, or the exit code of a run that worked. Only `reconcile --strict` fails on it. A commit that the task
has [answered](../../README.md) is left out, and so is a reverted one.

A commit about an issue is left out until it is merged. That is compared with the default branch of
`upstream`, or else `origin`, as of the last fetch. When that branch is not known, it says so.

## Limits

* Abbreviated IDs are not understood: "Closes task-a, -b" finds only `task-a`.
* It reads the latest 5,000 commits. That, or a shallow clone, is reported as partial.
* Work that no commit mentions stays unseen.
* `EGIT` is reported when there is no repository, no `git`, or a history that cannot be read.

## Untrusted repositories

This runs `git log`, and Git obeys the `.git/config` of the repository it is in. The extension
turns off signature checks, lazy fetching, replaced objects, optional locks and the pager, and
drops inherited `GIT_*` variables. Git's own advice still holds: do not run Git commands in a
`.git` directory that someone else made. Cloning is safe, since a clone gets its own config.
Unpacking an archive that contains a `.git` is not.

See the [extension experiments](../../lib/extensions/EXPERIMENTS.md) for what it is meant to
prove and when to delete it.
