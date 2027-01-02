# Which archive passed?

Two reviewers are testing one release. This is a fictional example you can
copy into any Markdown reader. Start with [the release plan](./ROADMAP.md).
Which check still needs a result? What evidence would let you close it?

Try these changes on a copy. At each step, follow the link from the plan.
Leave the Linux result alone.

1. Rename the linked file to `away.md`, keeping the old link. Does an empty
   search for unchecked boxes mean the release is ready?
2. Restore the filename. Add two lines above its heading. Where would you
   put the next result now?
3. Record a Mac pass on commit `b52ad18`. Is it the same archive?
4. Imagine the Mac reviewer retested the Linux commit successfully. Record
   the new result, then tick the corresponding box. Check the diff.

## What to look for

Both lines say “Check the archive”. Linux passed on `a31e42f`. The open
Mac check starts at line 5 in [the package roadmap](./package/ROADMAP.md)
and moves to line 7. The first Mac result is for a different commit.
Keep that observation when recording the retest.

A reader should distinguish an unread file from a completed check. It should
also leave you free to question a checked box. For example, remove the
retest result but leave the box checked. The list still looks finished.
The remaining evidence no longer supports that decision.

Here is one last handoff. Replace the Mac list with a quotation from the
previous release. Keep the current Linux result. What, if anything, does
the checked box establish about the release you are preparing?

```md
> ### Previous release
>
> - [x] Check the archive
```

Ask the next reviewer for the Mac result on `a31e42f`. They should be able
to keep the historical record and add a separate result for this release.
The same question works with a paper copy or any Markdown reader.

## Trying Diarie

From a Diarie checkout with dependencies installed, point these commands
at your copy. Use the same directory for each read.

```sh
plan=$(mktemp -d)
cp -R examples/release/. "$plan"
node cli.js how --root "$plan" --only roadmap
node cli.js ready --root "$plan" --only roadmap --filter pending --strict --json
```

Repeat the last two commands after each change. The missing link gives
partial coverage, a warning pointing to line 7 of the root plan and exit 2
from strict readiness. After the retest the same empty `items` list comes
with complete checkbox coverage and exit 0. Read the prose cited by `how`
to compare the commits. Diarie cannot verify a test result.

Try a third way to get an empty list. With the Mac check still open and
its file in place, save this as `diarie.config.json` in your copy.

```json
{
  "extensions": [["roadmap", { "files": ["ROADMAP.md"], "followLinks": false }]]
}
```

Run the same commands again. The search succeeded for the selected file.
Look at `searched.items` to see how many boxes that covers. Remove the
config file and repeat. Which file would you send the Mac reviewer?

For a second trial in the checkout, see `examples/archive-check/`. Put a
link to each build directly in its checkbox and let the project check
whether the two links agree.
