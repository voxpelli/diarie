# Diarie GitHub Issues extension

An experiment, not published. Reads the open issues of a GitHub repository as tasks.

```sh
diarie ready --only github
diarie ready --extension github --extension git
```

```text
  me/app/#12  [medium] Parser drops the last line
```

With [`diarie-git`](../diarie-git/README.md), a commit that says "Fixes #12" is shown as worth
checking while the issue is still open. GitHub closes an issue only when the commit reaches the
default branch, so this shows what your branch has already solved.

## What it reads

* The repository comes from the Git remotes: `upstream`, then `origin`, then the only one on
  github.com.
* Each open issue is a pending task. Pull requests are left out.
* "Blocked by" and open sub-issues hold an issue back, also when they are in another repository.
  Those issues are listed too, with what blocks them in turn. A blocker or sub-issue that you do
  not have access to still blocks.
* Labels are kept, but not interpreted. There is no priority.

## Access

Public repositories need no key. GitHub then allows 60 requests an hour from your address. One
run makes one request for each 100 issues, and one for each issue that is blocked or has open
sub-issues. Issues that are only found that way take up to 20 more. For private repositories, or more requests, set `GITHUB_TOKEN` or `GH_TOKEN`. It needs
read access to issues, and is only sent to `api.github.com`.

Unlike the others it uses the network, so it is slower, and stops the run when you are offline. That
goes for every run if you name it in `diarie.config.json`. `diarie ready --only diarium` goes without it. It only
reads. To go through a proxy, set `NODE_USE_ENV_PROXY=1`, which Node.js needs before it follows
`HTTPS_PROXY`.

Anyone can open an issue in a public repository, so treat titles as text from strangers. That
matters most when an agent reads the output.

## Limits

* It reads the first 1,000 open issues and pull requests, and reports the answer as partial if
  there are more.
* Of the issues that are only found as a blocker or sub-issue, it asks what blocks the first 10. The
  others are held back, and the answer is reported as partial.
* If GitHub refuses to say what blocks an issue, that issue is held back and the answer is partial. A
  rate limit, a refused key or a network error stops the run instead.
* If GitHub does not say how many blockers an issue has, the answer is partial too.
* github.com only, not GitHub Enterprise Server.
* An issue that was opened again counts as an answer to every commit that said "Fixes" until that
  day. GitHub does not say the day in the list, so each such issue takes one more request.
