# Diarie Tangled Issues extension

An experiment, not published. Reads the open issues of a [Tangled](https://tangled.org) project as
tasks. It needs no key.

```sh
diarie ready --source diarie-tangled
diarie ready --source diarium --source diarie-tangled --extension git
```

With [`diarie-git`](../diarie-git/README.md), a commit that says "Fixes" and the ID of an issue is
shown as worth checking while the issue is still open.

## What it reads

* The project comes from the Git remotes on tangled.org: `upstream`, then `origin`, then the only
  one. A remote that names a knot, the server that hosts the project, is not recognised.
* Each open issue is a pending task. Pull requests are left out.
* An issue with a number has an ID such as `#12`. Newer issues have a random key, and that is
  their ID.

Tangled keeps the issues of a project in the project's own account, on its knot. The extension
asks tangled.org where the project is, in the way that Git does, and then asks that server for
the issues. It refuses a server with an IP address or a local name, but a public name can still lead to
a private address. That is two requests for a project with fewer than 100 issues and pull requests.

## Limits

* Tangled has no dependencies between issues, so none of them is ever blocked.
* Labels, assignees and priority are not read.
* Tangled does not say that an issue was opened again. A merged commit that says "Fixes" is
  therefore raised until the issue is closed.
* It reads the first 2,000 issues and pull requests, open or not, and reports the answer as
  partial if there are more.
* It needs the network. To go through a proxy, set `NODE_USE_ENV_PROXY=1`.

Anyone may be able to open an issue, so treat titles as text from strangers.
