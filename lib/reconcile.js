import { claimedDone, isUnfinished, unambiguousTasks } from './evidence.js';
import { factKeyDisplay, factKeyToken } from './extensions-projection-ids.js';
import { sourceAt } from './extensions-projection.js';
import { readProblems } from './source-diagnostics.js';

/** @import { Coverage, FactKey, ProviderId, SourceExcerpt, UrlLocation } from './extensions-contract-types.d.ts' */
/** @import { Doubt } from './evidence.js' */
/** @import { loadProject } from './project.js' */
/** @import { GlobalId, Status } from './schema.js' */

/**
 * @typedef {{id:GlobalId,status:Status}} TaskState
 * @typedef {{provider:ProviderId,at:{file:string,line?:number}|UrlLocation}} Origin
 * @typedef {TaskState & {via:Origin[]}} Blocker The actual assertions behind this edge, if any.
 * @typedef {'depends-on'|'contains'} Relation
 */

/**
 * @typedef Subject What the disagreement is about, and where to change it.
 * @property {GlobalId} id
 * @property {Status} status
 * @property {FactKey} [key] The authored key. A slash in the display ID may belong to either component.
 * @property {ProviderId} [provider] Which source declared the task.
 * @property {{file:string,line?:number}|UrlLocation} [at]
 */

/**
 * @typedef {Subject & Doubt & {kind:'claimed-done'}} ClaimedDone An open task that something says is done.
 * @typedef {Subject & {kind:'closed-early',waitsFor:Blocker[],openChildren:Blocker[]}} ClosedEarly A completed task that depends on an unfinished one, or has one inside it.
 * @typedef {ClaimedDone|ClosedEarly} Disagreement
 */

/**
 * @typedef Reconciliation
 * @property {Disagreement[]} disagreements
 * @property {ClaimedDone[]} settled What the task has answered already.
 * @property {ClaimedDone[]} unmerged What is only said on a branch, about a task that is not in it.
 * @property {number} [graphTaskCount] Rows read from graph sources. Absent when there is no graph.
 * @property {string[]} compared Evidence sources compared with the graph. Empty cannot establish agreement.
 * @property {Coverage[]} coverage How much of the tasks and the evidence was read.
 * @property {{name:string,code:string,error:string}[]} unavailable Contributors that could not answer.
 * @property {string[]} messages What the contributors had to say about their answers.
 * @property {string[]} errors Errors in the task graph.
 * @property {string[]} warnings Input that changed or was left out.
 * @property {SourceExcerpt[]} [excerpts]
 */

/**
 * @param {Relation} relation
 * @param {FactKey} from
 * @param {FactKey} to
 * @returns {string}
 */
function relationToken (relation, from, to) {
  return JSON.stringify([relation, factKeyToken(from), factKeyToken(to)]);
}

/**
 * Compare what the tasks say with what else is known, and leave the judging to the reader.
 *
 * @param {Awaited<ReturnType<typeof loadProject>>} project
 * @returns {Reconciliation}
 */
export function reconcileProject (project) {
  const { contributions, facts, items } = project;
  const tasks = unambiguousTasks(project.tasks);
  /** @type {Map<string, Pick<Subject, 'at'|'key'|'provider'>>} */
  const declaredAt = new Map();
  /** @type {Map<string, Origin[]>} */
  const relations = new Map();
  for (const { facts: sourceFacts, provider } of project.snapshots) {
    for (const fact of sourceFacts) {
      if (fact.kind === 'observation') continue;
      const origin = { provider, at: 'file' in fact.at ? sourceAt(fact.at) : fact.at };
      if (fact.kind === 'declaration') {
        declaredAt.set(factKeyDisplay(fact.key), { key: fact.key, ...origin });
      } else if (fact.relation !== 'links-to') {
        const token = relationToken(fact.relation, fact.from, fact.to);
        relations.set(token, [...relations.get(token) ?? [], origin]);
      }
    }
  }
  /**
   * @param {Doubt} doubt
   * @returns {ClaimedDone}
   */
  const claimed = ({ id, status, ...rest }) => ({ id, status, kind: 'claimed-done', ...rest, ...declaredAt.get(id) });

  const { settled, standing, unmerged } = claimedDone({ contributions, facts, items, tasks });
  /** @type {Map<GlobalId, TaskState>} */
  const open = new Map();
  /** @type {Map<GlobalId, TaskState[]>} */
  const children = new Map();
  for (const { id, parent, status, type } of tasks) {
    if (!isUnfinished(status)) continue;
    open.set(id, { id, status });
    // A milestone inside a task is a marker, which `ready` does not wait for either.
    if (parent && type === 'task') children.set(parent, [...children.get(parent) ?? [], { id, status }]);
  }
  /**
   * The declaration and the relation may live in different sources. The projection
   * can also hold a task back with a synthetic dependency when parents conflict.
   *
   * @param {GlobalId} id
   * @param {Relation} relation
   * @param {TaskState} other
   * @returns {Blocker}
   */
  const blocker = (id, relation, other) => {
    const from = declaredAt.get(id)?.key;
    const to = declaredAt.get(other.id)?.key;
    const via = from && to ? relations.get(relationToken(relation, from, to)) : undefined;
    return { ...other, via: via ?? [] };
  };
  /** @type {ClosedEarly[]} */
  const early = tasks.flatMap(({ deps, id, status }) => {
    if (status !== 'completed') return [];
    const waitsFor = deps.flatMap(dep => open.get(dep) ?? []).map(other => blocker(id, 'depends-on', other));
    const openChildren = (children.get(id) ?? []).map(other => blocker(id, 'contains', other));
    if (!waitsFor.length && !openChildren.length) return [];
    return [{ id, status, kind: /** @type {const} */ ('closed-early'), waitsFor, openChildren, ...declaredAt.get(id) }];
  });

  const witnesses = contributions.filter(({ observations }) => observations !== undefined);
  const hasGraph = project.sourceKinds.includes('graph');
  const messages = contributions.flatMap(({ messages = [] }) => messages);
  if (!hasGraph) messages.push('No task graph to compare. Use diarie ready for checklist candidates.');
  return {
    ...(hasGraph && { graphTaskCount: project.tasks.length }),
    disagreements: [...standing.map(doubt => claimed(doubt)), ...early],
    settled: settled.map(doubt => claimed(doubt)),
    unmerged: unmerged.map(doubt => claimed(doubt)),
    compared: hasGraph
      ? [...(items.some(({ about }) => about !== undefined) ? ['checklist'] : []), ...witnesses.map(({ name }) => name)]
      : [],
    // A task that was not read cannot disagree, so what the sources missed counts too.
    coverage: [...project.coverage, ...witnesses.flatMap(({ coverage = [] }) => coverage)],
    unavailable: contributions.flatMap(entry => entry.error === undefined ? [] : [entry]),
    messages,
    ...readProblems(project),
  };
}
