# Source extension contract (protocol 1)

External source packages implement `SourcePlugin` from `diarie/extensions`. A source
returns a versioned snapshot; Diarie validates the snapshot before combining it with
other sources.

```js
import { providerId } from 'diarie/extensions';

/** @satisfies {import('diarie/extensions').SourcePlugin} */
const source = {
  name: 'example',
  async readSnapshot ({ root }) {
    return {
      protocol: 1,
      provider: providerId('example'),
      scope: root,
      facts: [],
      diagnostics: [],
      coverage: [{ scope: root, claim: 'all example records', state: 'complete' }],
    }
  },
}
```

## Facts

Protocol 1 has a discriminated `Fact` union:

* `declaration` owns an authored, namespaced key and declares a task or epic.
* `observation` keeps provider-local identity and may refer to a declaration. Checklist
  observations never become graph nodes by themselves.
* `relation` has an explicit semantic. `depends-on` and `contains` affect validated
  graph readiness; `links-to` is navigation only.

Every fact carries a source span. Use the `line` unit where you can: Diarie links to the
line of a `line` span, and only to the file for a `utf8` or `utf16` offset. A provider must preserve conflicting assertions and
their locations; later source order is never a conflict-resolution policy. Diarie reports a
second, different parent for the same child. Do not derive
a durable key from a title, heading, file/line location, or provider-local observation ID.

`FactKey` identity is the pair of `namespace` and `id`, not the concatenated
`namespace/id` string. Components may contain `/`; protocol 1 does not reserve it.
Diarie may display the pair as `namespace/id`, but internally compares and resolves the
structured components. If two different pairs produce the same display string, Diarie
reports an ambiguous projection rather than silently treating them as one declaration.

## Diagnostics and coverage

Snapshots carry native diagnostics with `error`, `warning`, or `notice` severity.
Coverage is a discriminated union of `complete`, `partial`, and `unknown`; the latter
two require a reason. Reading every page of a capped view is not complete coverage of the
underlying source, and an empty capped view is still incomplete.

`ready` and `stats` repeat error diagnostics, and warnings whose code ends in `_NORMALIZED`
or `_SKIPPED`. Use those suffixes when input was changed or left out. Other warnings and all
notices belong to `validate`.

A contributor's output may carry `coverage` in the same form. Partial coverage is shown and
makes `ready --strict` refuse.

The runtime exports `parseSnapshot()`, `assertSnapshot()`, and `isSnapshot()`. They reject
unknown protocol versions and unknown fields instead of silently dropping provider input.

## Package boundary

An extension package must:

* import the public `diarie/extensions` contract and never import Diarie repository paths;
* declare every runtime dependency in its own package;
* keep routine reads read-only and put no write/sync action behind source loading;
* provide its own package tests, declarations, README, and packed-package smoke test;
* report source-read failures with a machine-readable `ENOSOURCE` or `EREAD` code where
  applicable; malformed snapshots are reported as `ECONFIG`.

[`diarie-liggare`](../../packages/diarie-liggare/README.md) is the maintained
external-package example.

## Compatibility

Protocol 1 replaces the former `readSource() -> graph/checklist` shape. Project-level
`tasks`, `items`, `computeReady()`, and `computeStats()` remain projections over the
combined snapshots. Contributor extensions retain their separate contribution contract.
