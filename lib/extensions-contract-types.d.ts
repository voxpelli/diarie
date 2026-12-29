import type { PluginDefinition } from 'plugin-importer';

import type { Task } from './extensions.js';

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

export interface SourceContext<TOptions = Record<string, never>> {
  root: string
  source: string
  visitedFiles?: Set<string> | undefined
  version?: string | undefined
  rootOrigin?: 'flag' | 'environment' | 'discovered' | undefined
  options?: TOptions | undefined
}

export interface HowLimitation {
  description: string
  locations?: Array<{ file: string; line: number }>
  additionalLocations?: number
}

export interface HowDescription {
  covers: string[]
  limitations: HowLimitation[]
  files?: string[]
}

export interface SourcePlugin<
  TSnapshot extends Snapshot = Snapshot,
  TOptions = Record<string, never>
> extends PluginDefinition {
  name: string
  detect?: (context: SourceContext<TOptions>) => boolean | Promise<boolean>
  rootHint?: (context: Pick<SourceContext<TOptions>, 'root'>) => string | undefined
  readSnapshot: (context: SourceContext<TOptions>) => Promise<TSnapshot>
  how?: (
    context: SourceContext<TOptions>
  ) => HowDescription | Promise<HowDescription>
  lintSnapshot?: (context: SourceContext<TOptions>) => Promise<TSnapshot>
}

export type ParsedSnapshot = Snapshot;

export type Projection<Kind extends 'graph' | 'checklist'> =
  Kind extends 'graph' ? DeclarationFact | RelationFact : ObservationFact;

export declare const PROTOCOL_VERSION: 1;
export declare function parseSnapshot (value: unknown): ParsedSnapshot;
export declare function assertSnapshot (value: unknown): asserts value is ParsedSnapshot;
export declare function isSnapshot (value: unknown): value is ParsedSnapshot;
export declare function assertNever (value: never): never;
