import type { PluginDefinition } from 'plugin-importer';

import type { ChecklistItem, Task } from './extensions.js';

export type SourceSpanUnit = 'utf8' | 'utf16' | 'line';

export interface SourceSpan {
  file: string
  start: number
  end: number
  unit: SourceSpanUnit
}

/** A file, where no more than that is known. Never invent a line. */
export interface SourceFile {
  file: string
}

export type SourceLocation = SourceSpan | SourceFile;

/** For what lives at an `http` or `https` address and not in a file, such as an issue. */
export interface UrlLocation {
  url: string
}

declare const providerIdBrand: unique symbol;
declare const namespaceBrand: unique symbol;
declare const nativeIdBrand: unique symbol;

export type ProviderId<T extends string = string> = T & { readonly [providerIdBrand]: true };
export type FactNamespace<T extends string = string> = T & { readonly [namespaceBrand]: true };
export type NativeId<T extends string = string> = T & { readonly [nativeIdBrand]: true };

export declare function providerId <T extends string> (value: T): ProviderId<T>;
export declare function factNamespace <T extends string> (value: T): FactNamespace<T>;
export declare function nativeId <T extends string> (value: T): NativeId<T>;

export interface FactKey {
  namespace: FactNamespace
  id: string
}

export type TaskPayload = Omit<Task, 'id' | 'deps' | 'parent' | 'url'>;

export interface TaskDeclaration {
  kind: 'declaration'
  entity: 'task'
  key: FactKey
  /** In this project, references must include the namespace. */
  qualifiedOnly?: boolean | undefined
  payload: TaskPayload
  at: SourceLocation | UrlLocation
}

export interface EpicDeclaration {
  kind: 'declaration'
  entity: 'epic'
  key: FactKey
  /** In this project, references must include the namespace. */
  qualifiedOnly?: boolean | undefined
  payload: TaskPayload
  at: SourceLocation | UrlLocation
}

export type DeclarationFact = TaskDeclaration | EpicDeclaration;

export interface ChecklistObservationPayload {
  title: string
  /** Source text to show before the title, such as a comment's marker and condition. */
  annotation?: string | undefined
  /** A direct paragraph contains struck text. Its meaning belongs to the project. */
  hasStrikethrough?: boolean | undefined
  checked: boolean
  headings: string[]
  links: string[]
  issueRefs: string[]
}

export interface ChecklistObservation {
  kind: 'observation'
  role: 'checklist'
  /** Unique within one snapshot. Nothing else is promised, so it is no lasting identity. */
  nativeId: NativeId
  about?: FactKey
  payload: ChecklistObservationPayload
  at: SourceLocation
}

export type ObservationFact = ChecklistObservation;

/** A state of the project's history, for what has no place in its files. */
export interface RevisionLocation {
  /** A commit hash of 7 to 64 hexadecimal digits. */
  revision: string
}

export interface EvidencePayload {
  /** What is said about the task. It is a claim, and Diarie only shows it. */
  claim: 'completes'
  title: string
  /** The day it was said, as `YYYY-MM-DD` in UTC. */
  date?: string | undefined
  /**
   * Whether it has reached the default branch. Leave it out when that is not known, or means nothing.
   * A task that lives at an address waits for this. One in a file is on the same branch as the claim.
   */
  merged?: boolean | undefined
}

/** Something a contributor found that says a declared task is further along than its status. */
export interface EvidenceObservation {
  kind: 'observation'
  role: 'evidence'
  /** Unique within one answer. */
  nativeId: NativeId
  about: FactKey
  payload: EvidencePayload
  at: SourceLocation | UrlLocation | RevisionLocation
}

export interface DependencyRelation {
  kind: 'relation'
  relation: 'depends-on'
  from: FactKey
  to: FactKey
  at: SourceLocation | UrlLocation
}

export interface ContainmentRelation {
  kind: 'relation'
  relation: 'contains'
  from: FactKey
  to: FactKey
  at: SourceLocation | UrlLocation
}

export interface NavigationRelation {
  kind: 'relation'
  relation: 'links-to'
  fromScope: string
  toScope: string
  at: SourceLocation | UrlLocation
}

export type RelationFact =
  | DependencyRelation
  | ContainmentRelation
  | NavigationRelation;

export type Fact = DeclarationFact | ObservationFact | RelationFact;

interface CoverageScope {
  scope: string
  claim: string
  /** Explain the boundary of this count in plain output, even on a complete read. */
  note?: string | undefined
}

export interface CompleteCoverage extends CoverageScope {
  state: 'complete'
}

export interface PartialCoverage extends CoverageScope {
  state: 'partial'
  reason: string
}

export interface UnknownCoverage extends CoverageScope {
  state: 'unknown'
  reason: string
}

export type Coverage = CompleteCoverage | PartialCoverage | UnknownCoverage;

/** Text from the line a diagnostic points to. Count lines and UTF-16 columns from one. */
export interface SourceExcerpt {
  file: string
  line: number
  column: number
  /** Where text begins in the source line. Defaults to the first column. */
  startColumn?: number | undefined
  text: string
}

export interface SnapshotDiagnostic {
  severity: 'error' | 'warning' | 'notice'
  code: string
  message: string
  at?: SourceLocation | UrlLocation | SourceExcerpt
  /** The input was changed or left out, so the answer differs from the source. `ready` and `stats` say so. */
  effect?: 'changed' | 'omitted'
}

type MetadataValue = string | number | boolean | null | readonly MetadataValue[] | { readonly [key: string]: MetadataValue };

export interface SnapshotMetadata {
  fileCount?: number
  kind?: 'graph' | 'checklist'
  /** The source reports its own duplicates, dangling references and cycles, so Diarie does not repeat them. */
  validatesGraph?: boolean
  /** Extra fields must be JSON data so a later hook cannot change the accepted snapshot. */
  [key: string]: MetadataValue | undefined
}

export interface Snapshot<
  TFact extends Fact = Fact,
  TMetadata extends SnapshotMetadata = SnapshotMetadata
> {
  protocol: 1
  provider: ProviderId
  scope: string
  facts: TFact[]
  diagnostics: SnapshotDiagnostic[]
  /** At least one entry: a source that does not know what it covers says `unknown`. */
  coverage: Coverage[]
  metadata?: TMetadata | undefined
}

/** What every method is given. */
export interface ExtensionContext<Settings = undefined> {
  root: string
  /** What `parseSettings()` returned, or nothing when the project has no settings for the extension. */
  settings?: Settings | undefined
  version?: string | undefined
  /** Aborted when Diarie stops waiting. Close connections and child processes then. */
  signal?: AbortSignal | undefined
}

export interface HowLimitation {
  description: string
  /** Known changes or omissions in the selected input come before general guidance. */
  effect?: SnapshotDiagnostic['effect']
  /** A nonempty file path and a one-based line number for each example. */
  locations?: Array<{ file: string; line: number }> | undefined
  /** Number of further examples omitted from locations. */
  additionalLocations?: number | undefined
}

export interface HowDescription {
  covers: string[]
  limitations: HowLimitation[]
  files?: string[] | undefined
}

/** What an extension says about itself to people. Each is a single line, and shown by `diarie how`. */
export interface ExtensionAbout {
  /** The human-readable name, such as `Diarium`. */
  displayName?: string | undefined
  description?: string | undefined
  /** An `http` or `https` address where people can read more. */
  url?: string | undefined
}

export interface Reminder {
  id: number
  title: string
  /** Source text to show before the title in place of the default term and condition. */
  annotation?: string | undefined
  term: string
  condition: string | null
  source: { file: string; line: number }
}

/** What an extension adds beside the answer. It cannot change the answer. */
export interface ContributorOutput {
  /** Comments in the code to be reminded of. What has to be done now is a task or an open candidate instead. */
  reminders?: Reminder[] | undefined
  /** What the output covers. Anything but complete is reported. */
  coverage?: Coverage[] | undefined
  /** Plain text to show alongside the readiness result. */
  messages?: string[] | undefined
  /** Evidence about declared tasks. Shown as worth checking, and never changes what is ready. */
  observations?: EvidenceObservation[] | undefined
}

/**
 * The JSON data passed to a contributor is frozen at every level.
 * Keep branded strings intact when mapping the surrounding objects.
 */
type Frozen<T> = T extends string | number | boolean | null | undefined
  ? T
  : { readonly [K in keyof T]: Frozen<T[K]> };

export type ReadonlyTask = Frozen<Task>;

// Metadata values are already recursively readonly. Mapping the recursive
// index again would exhaust the type checker when calling contribute().
type FrozenSnapshot = Frozen<Omit<Snapshot, 'metadata'>> & {
  readonly metadata?: Readonly<SnapshotMetadata> | undefined
};

/** A frozen copy of the input to contribute() or lintTasks() for this read. */
export interface ContributorContext<Settings = undefined> extends ExtensionContext<Settings> {
  /** This extension's own snapshot from the same project read, when it states tasks too. */
  snapshot?: FrozenSnapshot | undefined
  tasks: readonly ReadonlyTask[]
  items: readonly Frozen<ChecklistItem>[]
  facts: readonly Frozen<Fact>[]
  signal: AbortSignal
}

export interface LintResult {
  errors: string[]
  warnings: string[]
  notices: string[]
  fileCount: number
  incomplete?: string[] | undefined
  excerpts?: SourceExcerpt[] | undefined
}

interface ExtensionMethods<Settings> {
  /** Checks the combined project during validation, without running contributions. */
  lintTasks (context: ContributorContext<Settings>): LintResult | Promise<LintResult>
  /** States tasks, checklist items and how they relate. Only this decides what is ready. */
  readSnapshot (context: ExtensionContext<Settings>): Promise<Snapshot>
  /** Adds what it knows about the work, beside the answer. */
  contribute (context: ContributorContext<Settings>): Promise<ContributorOutput>
}

interface ExtensionBase<Settings> extends PluginDefinition, ExtensionAbout, Partial<ExtensionMethods<Settings>> {
  /** The machine name, which selects it: `foo` for the package `diarie-foo`. */
  name: string
  /** Checks what the project's config has for it. Without this it takes no settings. */
  parseSettings? (value: unknown, context: { root: string, signal: AbortSignal }): Settings | Promise<Settings>
  how? (context: ExtensionContext<Settings>): HowDescription | Promise<HowDescription>
  /** The same facts as `readSnapshot()`, with the diagnostics that only `validate` shows. */
  lintSnapshot? (context: ExtensionContext<Settings>): Promise<Snapshot>
}

/** One or more hooks. A validation rule can rely entirely on other sources. */
export type ExtensionPlugin<Settings = undefined> = ExtensionBase<Settings> & (
  Pick<ExtensionMethods<Settings>, 'readSnapshot'> |
  ({ lintSnapshot?: never } & (
    Pick<ExtensionMethods<Settings>, 'contribute'> |
    Pick<ExtensionMethods<Settings>, 'lintTasks'>
  ))
);

export type ParsedSnapshot = Snapshot;

export type Projection<Kind extends 'graph' | 'checklist'> =
  Kind extends 'graph' ? DeclarationFact | RelationFact : ObservationFact;

export declare const PROTOCOL_VERSION: 1;
export declare function parseSnapshot (value: unknown): ParsedSnapshot;
export declare function parseContribution (value: unknown): ContributorOutput;
export declare function assertSnapshot (value: unknown): asserts value is ParsedSnapshot;
export declare function isSnapshot (value: unknown): value is ParsedSnapshot;
export declare function assertNever (value: never): never;
