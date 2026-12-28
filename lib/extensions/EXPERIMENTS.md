# Extension contract experiments

The current source contract distinguishes graph tasks and checklist candidates.
Diarium (YAML), Markdown, and Liggare use the same project contract. One graph source is allowed per
project load, with optional checklist sources alongside it. Each extension can
provide a `lintTasks(context)` hook. Lint hooks can report incomplete
validation. Optional contributors can omit the hook. The public
`lintTasks(rawYamlFiles)` library helper remains the YAML validator.

The contract is storage-agnostic. Core project loading decides source order,
graph/checklist composition, diagnostics, and whether a root was selected
explicitly. Diarium alone owns YAML paths, parsing, serialization, store errors,
and whole-store validation. Markdown and Liggare never infer graph semantics.
An extension may therefore add evidence or guidance without becoming a second
implementation of readiness or storage.

## Proposed separation of facts and projections

Try a versioned snapshot that can carry several types of facts in one result.
These are examples for discussion.

```ts
type Key = { namespace: string; id: string };
type Span = { path: string; start: number; end: number; unit: 'utf8' | 'utf16' };
type Fact =
  | { kind: 'declaration'; key: Key; at: Span; entity: 'task' | 'epic' }
  | { kind: 'observation'; nativeId: string; about?: Key; at: Span; evidence: string[] }
  | { kind: 'relation'; relation: 'contains' | 'depends-on' | 'links-to'; from: Key; to: Key; at: Span };

type Snapshot = {
  protocol: 1;
  provider: string;
  scope: string;
  facts: Fact[];
  diagnostics: { code: string; message: string; at?: Span }[];
  coverage: { scope: string; claim: string; state: 'complete' | 'partial' | 'unknown'; reason?: string }[];
};
```

A declaration owns an authored key. Observations can refer to that key and retain
their provider-local identity. Require an explicit alias or reference to
associate work across providers. Preserve conflicting assertions with source
locations for the user to inspect.

Keep navigation, optional section rollups, and authored containment separate.
An epic can own a child roadmap through an explicit relation. Two headings can
link to that roadmap without both owning its work. Only validated scheduling
relations affect readiness.

Coverage answers a specific question for a specific scope. Reading every page
of due TODOs confirms pagination of the current ledger view. It leaves the
underlying scan coverage and an epic's completion open. Preserve observed due
items even when the scope is partial.

## Lint and effects

Providers check native inputs. YAML lint needs the raw rows, including rows
normalisation drops. Once multiple providers can emit graph declarations,
run shared identity, containment, and cycle checks over the combined facts.
Keep `how()` for setup guidance and separate any future `refresh()` action
from observations and native lint. An explicit Liggare source currently
validates its ledger response using the read-only MCP tool.

## Reversible experiment

Use the proposed [shared Liggare fixtures](https://github.com/voxpelli/liggare-mcp/issues/41)
to explore portable source observations before choosing a public schema.
Run a shadow projection from YAML declarations plus one synthetic Liggare due
observation with an authored reference. Compare readiness with the YAML-only
result and see whether an explanation can cite that observation without adding
a task or changing its claim.

Then add a Markdown epic fixture with a shared sub-roadmap, a navigation
cycle, and one explicit containment edge. Reject the design if adapters must
invent durable IDs, treat navigation as scheduling, or claim complete coverage
to produce useful results. If section rollups answer the real workflow, keep
them as a smaller experiment.
