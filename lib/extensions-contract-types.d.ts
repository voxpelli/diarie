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

export type TaskPayload = Omit<Task, 'id' | 'deps' | 'parent'>;

export interface TaskDeclaration {
  kind: 'declaration'
  entity: 'task'
  key: FactKey
  payload: TaskPayload
  at: SourceLocation | UrlLocation
}

export interface EpicDeclaration {
  kind: 'declaration'
  entity: 'epic'
  key: FactKey
  payload: TaskPayload
  at: SourceLocation | UrlLocation
}

export type DeclarationFact = TaskDeclaration | EpicDeclaration;

export interface ChecklistObservationPayload {
  title: string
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

export interface CompleteCoverage {
  scope: string
  claim: string
  state: 'complete'
}

export interface PartialCoverage {
  scope: string
  claim: string
  state: 'partial'
  reason: string
}

export interface UnknownCoverage {
  scope: string
  claim: string
  state: 'unknown'
  reason: string
}

export type Coverage = CompleteCoverage | PartialCoverage | UnknownCoverage;

export interface SnapshotDiagnostic {
  severity: 'error' | 'warning' | 'notice'
  code: string
  message: string
  at?: SourceLocation | UrlLocation
  /** The input was changed or left out, so the answer differs from the source. `ready` and `stats` say so. */
  effect?: 'changed' | 'omitted'
}

export interface SnapshotMetadata {
  fileCount?: number
  kind?: 'graph' | 'checklist'
  /** The source reports its own duplicates, dangling references and cycles, so Diarie does not repeat them. */
  validatesGraph?: boolean
  [key: string]: unknown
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

export interface SourceContext {
  root: string
  source: string
  /** Canonical paths already read in this project load. */
  visitedFiles?: Set<string> | undefined
  version?: string | undefined
  rootOrigin?: 'flag' | 'environment' | 'discovered' | undefined
  /** Aborted when Diarie stops waiting. Close connections and child processes then. */
  signal?: AbortSignal | undefined
}

export interface HowLimitation {
  description: string
  locations?: Array<{ file: string; line: number }> | undefined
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

export interface SourcePlugin<TSnapshot extends Snapshot = Snapshot> extends PluginDefinition, ExtensionAbout {
  /** The machine name, which selects it: `foo` for the package `diarie-foo`. */
  name: string
  detect?: (context: SourceContext) => boolean | Promise<boolean>
  rootHint?: (context: Pick<SourceContext, 'root'>) => string | undefined
  readSnapshot: (context: SourceContext) => Promise<TSnapshot>
  how?: (context: SourceContext) => HowDescription | Promise<HowDescription>
  lintSnapshot?: (context: SourceContext) => Promise<TSnapshot>
}

export interface Reminder {
  id: number
  title: string
  term: string
  condition: string | null
  source: { file: string; line: number }
}

/** What a contributor adds beside the answer. It cannot change the answer. */
export interface ContributorOutput {
  /** Due reminders with source locations. */
  due?: Reminder[] | undefined
  /** What the output covers. Anything but complete is reported. */
  coverage?: Coverage[] | undefined
  /** Plain text to show alongside the readiness result. */
  messages?: string[] | undefined
  /** Evidence about declared tasks. Shown as worth checking, and never changes what is ready. */
  observations?: EvidenceObservation[] | undefined
}

/** A frozen copy of what the sources stated. */
export interface ContributorContext {
  root: string
  version?: string | undefined
  sources: readonly string[]
  tasks: readonly Task[]
  items: readonly ChecklistItem[]
  facts: readonly Fact[]
  /** Aborted when Diarie stops waiting. Close connections and child processes then. */
  signal: AbortSignal
}

export interface LintResult {
  errors: string[]
  warnings: string[]
  notices: string[]
  fileCount: number
  incomplete?: string[] | undefined
}

export interface ContributorPlugin extends PluginDefinition, ExtensionAbout {
  /** The machine name, which selects it: `foo` for the package `diarie-foo`. */
  name: string
  contribute: (context: ContributorContext) => Promise<ContributorOutput>
  how?: (context: { root: string; signal: AbortSignal }) => HowDescription | Promise<HowDescription>
  lintTasks?: (
    context: { root: string; sources: readonly string[]; signal: AbortSignal }
  ) => LintResult | Promise<LintResult>
}

export type ParsedSnapshot = Snapshot;

export type Projection<Kind extends 'graph' | 'checklist'> =
  Kind extends 'graph' ? DeclarationFact | RelationFact : ObservationFact;

export declare const PROTOCOL_VERSION: 1;
export declare function parseSnapshot (value: unknown): ParsedSnapshot;
export declare function parseContribution (value: unknown): ContributorOutput;
export declare function assertSnapshot (value: unknown): asserts value is ParsedSnapshot;
export declare function isSnapshot (value: unknown): value is ParsedSnapshot;
export declare function assertNever (value: never): never;
