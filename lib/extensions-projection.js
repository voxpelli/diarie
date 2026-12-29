import { assertNever } from './extensions-contract.js';
import {
  factKeyDisplay, factKeyToken, globalIdFromKey,
} from './extensions-projection-ids.js';

/** @import { ChecklistItem, LintResult, Task } from './extensions.js' */
/** @import { Coverage, Fact, FactKey, ObservationFact, RelationFact, Snapshot, SnapshotDiagnostic, SourceSpan } from './extensions-contract-types.d.ts' */

/**
 * @param {FactKey} key
 * @returns {string}
 */
function keyLabel (key) {
  return JSON.stringify({ namespace: String(key.namespace), id: key.id });
}

/**
 * @param {SourceSpan} at
 * @returns {{file:string,line:number}}
 */
function sourceAt (at) {
  return { file: at.file, line: at.unit === 'line' ? at.start : at.start + 1 };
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
 *   facts:Fact[]
 * }}
 */
export function projectSnapshots (snapshots) {
  /** @type {Map<string,Task>} */
  const tasksByKey = new Map();
  /** @type {Map<string,FactKey>} */
  const declarationKeys = new Map();
  /** @type {Map<string,SourceSpan>} */
  const declarationSpans = new Map();
  /** @type {Map<string,Map<string,FactKey>>} */
  const displayOwners = new Map();
  /** @type {ChecklistItem[]} */
  const items = [];
  /** @type {Array<{fact:ObservationFact, source:{file:string,line:number}}>} */
  const pendingItems = [];
  /** @type {RelationFact[]} */
  const relations = [];
  /** @type {string[]} */
  const errors = [];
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
      const location = `${diagnostic.at?.file ?? snapshot.provider}${diagnostic.at ? `:${sourceAt(diagnostic.at).line}` : ''}`;
      const message = `${location}: ${diagnostic.message}`;
      if (diagnostic.severity === 'error') errors.push(message);
      else if (diagnostic.severity === 'warning' && diagnostic.code.endsWith('_NORMALIZED')) warnings.push(message);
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
          if (declarationKeys.has(token) || ambiguousKeys.has(token)) {
            const first = declarationSpans.get(token);
            errors.push(
              `${fact.at.file}: duplicate declaration "${display}" (${keyLabel(key)})` +
              `${first ? ` (first at ${first.file})` : ''}`
            );
            tasksByKey.delete(token);
            declarationKeys.delete(token);
            ambiguousKeys.add(token);
            continue;
          }

          declarationKeys.set(token, key);
          declarationSpans.set(token, fact.at);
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
            errors.push(`${fact.at.file}: display id "${display}" is ambiguous across ${keys}`);
            owners.set(token, key);
            continue;
          }

          owners.set(token, key);
          tasksByKey.set(token, {
            id: globalIdFromKey(key),
            ...fact.payload,
            deps: [],
          });

          break;
        }
        case 'observation':
          if (!sourceKinds.includes('checklist')) sourceKinds.push('checklist');
          pendingItems.push({ fact, source: sourceAt(fact.at) });

          break;

        case 'relation':
          relations.push(fact);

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
        errors.push(`${fact.at.file}: observation references ambiguous declaration ${keyLabel(fact.about)}`);
      } else if (owners && !owners.has(token)) {
        errors.push(
          `${fact.at.file}: observation display "${display}" refers to a different structured key ` +
          `than ${keyLabel(fact.about)}`
        );
      } else {
        items.push({ ...item, about: display });
        continue;
      }
    }
    items.push(item);
  }

  for (const relation of relations) {
    if (relation.relation === 'links-to') continue;
    const fromToken = factKeyToken(relation.from);
    const toToken = factKeyToken(relation.to);
    const from = tasksByKey.get(fromToken);
    const to = factKeyDisplay(relation.to);
    if (!from) {
      const state = ambiguousKeys.has(fromToken) ? 'ambiguous' : 'missing';
      errors.push(`${relation.at.file}: ${relation.relation} relation references ${state} declaration ${keyLabel(relation.from)}`);
      continue;
    }
    if (relation.relation === 'depends-on') {
      const displayOwner = displayOwners.get(to);
      if (displayOwner && !displayOwner.has(toToken)) {
        errors.push(
          `${relation.at.file}: depends-on relation display "${to}" refers to a different structured key ` +
          `than ${keyLabel(relation.to)}`
        );
        continue;
      }
      const dependency = globalIdFromKey(relation.to);
      if (!from.deps.includes(dependency)) {
        from.deps.push(dependency);
      }
      if (ambiguousKeys.has(toToken)) {
        errors.push(`${relation.at.file}: depends-on relation references ambiguous declaration ${keyLabel(relation.to)}`);
      } else if (!tasksByKey.has(toToken)) {
        errors.push(`${relation.at.file}: ${relation.relation} relation references missing declaration "${to}"`);
      }
    } else if (relation.relation === 'contains') {
      const displayOwner = displayOwners.get(to);
      if (displayOwner && !displayOwner.has(toToken)) {
        errors.push(
          `${relation.at.file}: contains relation display "${to}" refers to a different structured key ` +
          `than ${keyLabel(relation.to)}`
        );
        continue;
      }
      if (ambiguousKeys.has(toToken)) {
        errors.push(`${relation.at.file}: contains relation references ambiguous declaration ${keyLabel(relation.to)}`);
        continue;
      }
      const child = tasksByKey.get(toToken);
      if (child) child.parent = from.id;
      else errors.push(`${relation.at.file}: ${relation.relation} relation references missing declaration "${to}"`);
    } else {
      assertNever(relation);
    }
  }

  if (snapshots.length > 1) {
    /** @type {Map<string,string>} */
    const tokenByDisplay = new Map([...tasksByKey].map(([token, task]) => [task.id, token]));
    /** @type {Map<string,string[]>} */
    const blockers = new Map([...tasksByKey].map(([token, task]) => [
      token,
      [...task.deps].map(dep => tokenByDisplay.get(dep) ?? `external:${dep}`),
    ]));
    for (const [token, task] of tasksByKey) {
      if (task.parent) {
        const parentToken = tokenByDisplay.get(task.parent);
        if (parentToken) {
          const children = blockers.get(parentToken);
          if (children) children.push(token);
        }
      }
    }
    /** @type {Set<string>} */
    const visiting = new Set();
    /** @type {Set<string>} */
    const visited = new Set();
    /**
     * @param {string} token
     * @returns {string|undefined}
     */
    const visit = token => {
      if (visiting.has(token)) return token;
      if (visited.has(token)) return;
      visiting.add(token);
      for (const blocker of blockers.get(token) ?? []) {
        if (!blockers.has(blocker)) continue;
        const cycle = visit(blocker);
        if (cycle) return cycle;
      }
      visiting.delete(token);
      visited.add(token);
    };
    for (const token of blockers.keys()) {
      const cycle = visit(token);
      if (cycle) {
        errors.push(`combined graph cycle involving declaration "${tasksByKey.get(cycle)?.id ?? cycle}"`);
        break;
      }
    }
  }

  return {
    tasks: [...tasksByKey.values()],
    items,
    sourceKinds,
    coverage: snapshots.flatMap(snapshot => snapshot.coverage),
    diagnostics: snapshots.flatMap(snapshot => snapshot.diagnostics),
    warnings,
    validation: { errors, warnings: validationWarnings, notices, fileCount },
    facts: snapshots.flatMap(snapshot => snapshot.facts),
  };
}
