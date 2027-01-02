import { blockingCycles } from './blocking-cycles.js';
import { assertNever } from './extensions-contract.js';
import { sourceExcerpts } from './source-diagnostics.js';
import {
  factKeyDisplay, factKeyToken, globalIdFromKey, unresolvedIdFromKey,
} from './extensions-projection-ids.js';

/** @import { ChecklistItem, Task } from './extensions.js' */
/** @import { GlobalId } from './schema.js' */
/** @import { ContainmentRelation, Coverage, DependencyRelation, Fact, FactKey, LintResult, ObservationFact, RelationFact, Snapshot, SnapshotDiagnostic, SourceExcerpt, SourceLocation, UrlLocation } from './extensions-contract-types.d.ts' */

/**
 * @param {FactKey} key
 * @returns {string}
 */
function keyLabel (key) {
  return JSON.stringify({ namespace: String(key.namespace), id: key.id });
}

/**
 * Only a `line` span knows its line. A byte or character offset is not one, and a link to the
 * wrong line is worse than a link to the file.
 *
 * @param {SourceLocation} at
 * @returns {{file:string,line?:number}}
 */
export function sourceAt (at) {
  return { file: at.file, ...('unit' in at && at.unit === 'line' && { line: at.start }) };
}

/**
 * @param {SourceLocation|UrlLocation|SourceExcerpt} at
 * @returns {string}
 */
export function locationLabel (at) {
  if ('url' in at) return at.url;
  if ('line' in at) return `${at.file}:${at.line}:${at.column}`;
  const { file, line } = sourceAt(at);
  return line === undefined ? file : `${file}:${line}`;
}

/**
 * A source such as Diarium checks its own graph, and says more about a problem than this can. Its
 * claim to do so only counts when it did report an error, and only for what it could see alone.
 *
 * @param {ReadonlyArray<Snapshot|undefined>} origins
 * @returns {boolean}
 */
function selfReported (origins) {
  const [origin] = origins;
  return origins.every(other => other === origin) &&
    origin?.metadata?.validatesGraph === true &&
    origin.diagnostics.some(({ severity }) => severity === 'error');
}

/**
 * @param {readonly Snapshot[]} snapshots
 * @returns {{
 *   tasks:Task[],
 *   items:ChecklistItem[],
 *   sourceKinds:Array<'graph'|'checklist'>,
 *   coverage:Coverage[],
 *   diagnostics:SnapshotDiagnostic[],
 *   warnings:string[],
 *   validation:LintResult,
 *   compositionErrors:string[],
 *   facts:Fact[]
 * }} `compositionErrors` leaves out what a source already reported about itself.
 */
export function projectSnapshots (snapshots) {
  /**
   * EVERY declared row, in order. An ambiguous row stays here so that core can surface it as a
   * duplicate; deleting it made `stats` and `ready` answer for a smaller backlog in silence.
   *
   * @type {Task[]}
   */
  const tasks = [];
  /** @type {Map<string,Task[]>} */
  const copiesByKey = new Map();
  /** @type {Map<string,Task>} */
  const tasksByKey = new Map();
  /** @type {Map<string,FactKey>} */
  const declarationKeys = new Map();
  /** @type {Map<string,SourceLocation|UrlLocation>} */
  const declarationSpans = new Map();
  /** @type {Map<string,Map<string,FactKey>>} */
  const displayOwners = new Map();
  /** @type {ChecklistItem[]} */
  const items = [];
  /** @type {Array<{fact:ObservationFact, source:{file:string,line?:number}}>} */
  const pendingItems = [];
  /** @type {Array<{fact:RelationFact, origin:Snapshot}>} */
  const relations = [];
  // A row has one parent slot. Choose its representative by structured identity
  // so even the distinction between children and fallback blockers is stable.
  /** @type {Map<string,FactKey>} */
  const parents = new Map();
  /** @type {Map<string,Snapshot>} */
  const declarationOrigins = new Map();
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const compositionErrors = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const validationWarnings = [];
  /** @type {string[]} */
  const notices = [];
  /** @type {Set<string>} */
  const ambiguousKeys = new Set();
  /** @type {Array<'graph'|'checklist'>} */
  const sourceKinds = [];
  let fileCount = 0;

  /**
   * @param {string} message
   * @param {Array<Snapshot|undefined>} origins None when no single source could have seen it.
   * @returns {void}
   */
  const fail = (message, ...origins) => {
    if (selfReported(origins)) return;
    errors.push(message);
    compositionErrors.push(message);
  };

  for (const snapshot of snapshots) {
    if (snapshot.metadata && typeof snapshot.metadata === 'object' && 'kind' in snapshot.metadata &&
        (snapshot.metadata['kind'] === 'graph' || snapshot.metadata['kind'] === 'checklist') &&
        !sourceKinds.includes(snapshot.metadata['kind'])) {
      sourceKinds.push(snapshot.metadata['kind']);
    }
    if (snapshot.metadata && typeof snapshot.metadata === 'object' && 'fileCount' in snapshot.metadata &&
        typeof snapshot.metadata['fileCount'] === 'number') {
      fileCount += snapshot.metadata['fileCount'];
    }
    for (const diagnostic of snapshot.diagnostics) {
      const message = `${diagnostic.at ? locationLabel(diagnostic.at) : snapshot.provider}: ${diagnostic.message}`;
      if (diagnostic.severity === 'error') errors.push(message);
      else if (diagnostic.severity === 'warning' && diagnostic.effect) warnings.push(message);
      else if (diagnostic.severity === 'warning') validationWarnings.push(message);
      else notices.push(message);
    }

    for (const fact of snapshot.facts) {
      switch (fact.kind) {
        case 'declaration': {
          if (!sourceKinds.includes('graph')) sourceKinds.push('graph');
          const { key } = fact;
          const token = factKeyToken(key);
          const display = factKeyDisplay(key);
          const { labels } = fact.payload;
          /** @type {Task} */
          const task = {
            id: globalIdFromKey(key),
            ...fact.payload,
            ...(fact.entity === 'epic' && !labels?.includes('epic') && { labels: [...labels ?? [], 'epic'] }),
            deps: [],
            ...('url' in fact.at && { url: fact.at.url }),
          };
          tasks.push(task);
          copiesByKey.set(token, [...copiesByKey.get(token) ?? [], task]);

          if (declarationKeys.has(token) || ambiguousKeys.has(token)) {
            const first = declarationSpans.get(token);
            fail(
              `${locationLabel(fact.at)}: duplicate declaration "${display}" (${keyLabel(key)})` +
              `${first ? ` (first at ${locationLabel(first)})` : ''}`,
              snapshot, declarationOrigins.get(token)
            );
            tasksByKey.delete(token);
            declarationKeys.delete(token);
            ambiguousKeys.add(token);
            continue;
          }

          declarationKeys.set(token, key);
          declarationSpans.set(token, fact.at);
          declarationOrigins.set(token, snapshot);
          let owners = displayOwners.get(display);
          if (!owners) {
            owners = new Map();
            displayOwners.set(display, owners);
          }
          if (owners.size > 0) {
            const previous = [...owners.entries()];
            for (const [ownerToken] of previous) {
              tasksByKey.delete(ownerToken);
              declarationKeys.delete(ownerToken);
              ambiguousKeys.add(ownerToken);
            }
            declarationKeys.delete(token);
            ambiguousKeys.add(token);
            const keys = [...previous.map(([, owner]) => owner), key]
              .map(owner => keyLabel(owner)).join(', ');
            fail(`${locationLabel(fact.at)}: display id "${display}" is ambiguous across ${keys}`);
            owners.set(token, key);
            continue;
          }

          owners.set(token, key);
          tasksByKey.set(token, task);

          break;
        }
        case 'observation':
          if (!sourceKinds.includes('checklist')) sourceKinds.push('checklist');
          pendingItems.push({ fact, source: sourceAt(fact.at) });

          break;

        case 'relation':
          relations.push({ fact, origin: snapshot });
          if (fact.relation === 'contains') {
            const child = factKeyToken(fact.to);
            const current = parents.get(child);
            if (!current || factKeyToken(fact.from) < factKeyToken(current)) parents.set(child, fact.from);
          }

          break;

        default:
          assertNever(fact);
      }
    }
  }

  for (const { fact, source } of pendingItems) {
    const item = { ...fact.payload, source };
    if (fact.about) {
      const token = factKeyToken(fact.about);
      const display = factKeyDisplay(fact.about);
      const owners = displayOwners.get(display);
      if (ambiguousKeys.has(token)) {
        fail(`${locationLabel(fact.at)}: observation references ambiguous declaration ${keyLabel(fact.about)}`);
      } else if (owners && !owners.has(token)) {
        fail(
          `${locationLabel(fact.at)}: observation display "${display}" refers to a different structured key ` +
          `than ${keyLabel(fact.about)}`);
      } else if (owners) {
        items.push({ ...item, about: display });
        continue;
      } else {
        fail(`${locationLabel(fact.at)}: observation references missing declaration ${keyLabel(fact.about)}`);
      }
    }
    items.push(item);
  }

  /**
   * @param {FactKey} key
   * @returns {GlobalId}
   */
  const idOf = key => {
    const owners = displayOwners.get(factKeyDisplay(key));
    return owners && !owners.has(factKeyToken(key)) ? unresolvedIdFromKey(key, displayOwners) : globalIdFromKey(key);
  };

  /** @type {Map<string,Map<string,{relation:DependencyRelation|ContainmentRelation,local:boolean}>>} */
  const blocking = new Map();
  for (const token of tasksByKey.keys()) blocking.set(token, new Map());

  for (const { fact: relation, origin } of relations) {
    if (relation.relation === 'links-to') continue;
    const fromToken = factKeyToken(relation.from);
    const toToken = factKeyToken(relation.to);
    const to = factKeyDisplay(relation.to);
    // An unresolved end is reported AND kept on the row. The edge is what makes core withhold the
    // task, so dropping it here would offer blocked or orphaned work as ready.
    if (!tasksByKey.has(fromToken)) {
      const state = ambiguousKeys.has(fromToken) ? 'ambiguous' : 'missing';
      fail(`${locationLabel(relation.at)}: ${relation.relation} relation references ${state} declaration ${keyLabel(relation.from)}`, origin);
    }
    const displayOwner = displayOwners.get(to);
    if (displayOwner && !displayOwner.has(toToken)) {
      fail(
        `${locationLabel(relation.at)}: ${relation.relation} relation display "${to}" refers to a different structured key ` +
        `than ${keyLabel(relation.to)}`,
        origin
      );
    } else if (ambiguousKeys.has(toToken)) {
      fail(`${locationLabel(relation.at)}: ${relation.relation} relation references ambiguous declaration ${keyLabel(relation.to)}`, origin);
    } else if (!tasksByKey.has(toToken)) {
      fail(`${locationLabel(relation.at)}: ${relation.relation} relation references missing declaration "${to}"`, origin);
    }
    // Both relations point from the blocked task to its blocker. Keep the
    // original location, even when the row projection only has room for a dep.
    const edges = blocking.get(fromToken);
    if (edges && tasksByKey.has(toToken)) {
      const local = selfReported([origin, declarationOrigins.get(fromToken), declarationOrigins.get(toToken)]);
      if (!edges.has(toToken) || local) edges.set(toToken, { relation, local });
    }
    if (relation.relation === 'depends-on') {
      const dependency = idOf(relation.to);
      for (const task of copiesByKey.get(fromToken) ?? []) {
        if (!task.deps.includes(dependency)) task.deps.push(dependency);
      }
    } else if (relation.relation === 'contains') {
      const parent = idOf(relation.from);
      if (!tasksByKey.has(toToken)) {
        // No single row can answer for the child, so the parent has to name it.
        const child = idOf(relation.to);
        for (const task of copiesByKey.get(fromToken) ?? []) {
          if (!task.deps.includes(child)) task.deps.push(child);
        }
      }
      for (const child of copiesByKey.get(toToken) ?? []) {
        child.parent = idOf(parents.get(toToken) ?? relation.from);
        if (child.parent !== parent) {
          fail(`${locationLabel(relation.at)}: "${to}" has conflicting parents "${child.parent}" and "${parent}"`);
          // Match childrenByParent: only child tasks block through containment.
          // An unresolved child already holds back every parent above.
          if (child.type === 'task' && tasksByKey.has(toToken)) {
            for (const task of copiesByKey.get(fromToken) ?? []) {
              if (!task.deps.includes(child.id)) task.deps.push(child.id);
            }
          }
          if (!tasksByKey.has(fromToken) && !child.deps.includes(parent)) child.deps.push(parent);
        }
      }
    } else {
      assertNever(relation);
    }
  }

  for (const cycle of blockingCycles(blocking, edge => !edge.local)) {
    const first = cycle[0].edge.relation;
    const head = factKeyDisplay(first.from);
    const path = head + cycle.map(({ edge: { relation } }) =>
      ` ${relation.relation === 'contains' ? '⊃' : '→'} ${factKeyDisplay(relation.to)}`).join('');
    fail(`${locationLabel(first.at)}: combined graph cycle involving declaration "${head}": ${path} (→ depends on, ⊃ contains)`);
  }

  const diagnostics = snapshots.flatMap(snapshot => snapshot.diagnostics);
  return {
    tasks,
    items,
    sourceKinds,
    coverage: snapshots.flatMap(snapshot => snapshot.coverage),
    diagnostics,
    warnings,
    compositionErrors,
    validation: { errors, warnings: validationWarnings, notices, fileCount, ...sourceExcerpts(diagnostics) },
    facts: snapshots.flatMap(snapshot => snapshot.facts),
  };
}
