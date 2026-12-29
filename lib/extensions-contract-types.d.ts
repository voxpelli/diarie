import type { PluginDefinition } from 'plugin-importer';

import type { ChecklistItem, Task } from './extensions.js';

export type SourceSpanUnit = 'utf8' | 'utf16' | 'line';

export interface SourceSpan {
  file: string
  start: number
  end: number
  unit: SourceSpanUnit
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
  at: SourceSpan
}

export interface EpicDeclaration {
  kind: 'declaration'
  entity: 'epic'
  key: FactKey
  payload: TaskPayload
  at: SourceSpan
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
  nativeId: NativeId
  about?: FactKey
  payload: ChecklistObservationPayload
  at: SourceSpan
}

export type ObservationFact = ChecklistObservation;

export interface DependencyRelation {
  kind: 'relation'
  relation: 'depends-on'
  from: FactKey
  to: FactKey
  at: SourceSpan
}

export interface ContainmentRelation {
  kind: 'relation'
  relation: 'contains'
  from: FactKey
  to: FactKey
  at: SourceSpan
}

export interface NavigationRelation {
  kind: 'relation'
  relation: 'links-to'
  fromScope: string
  toScope: string
  at: SourceSpan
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
  at?: SourceSpan
}

export interface SnapshotMetadata {
  fileCount?: number
  kind?: 'graph' | 'checklist'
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

export interface SourcePlugin<TSnapshot extends Snapshot = Snapshot> extends PluginDefinition {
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

export interface ContributorPlugin extends PluginDefinition {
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
