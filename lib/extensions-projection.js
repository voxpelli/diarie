import { assertNever } from './extensions-contract.js';
import {
  factKeyDisplay, factKeyToken, globalIdFromKey, unresolvedIdFromKey,
} from './extensions-projection-ids.js';

/** @import { ChecklistItem, Task } from './extensions.js' */
/** @import { GlobalId } from './schema.js' */
/** @import { Coverage, Fact, FactKey, LintResult, ObservationFact, RelationFact, Snapshot, SnapshotDiagnostic, SourceLocation, UrlLocation } from './extensions-contract-types.d.ts' */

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
 * @param {SourceLocation|UrlLocation} at
 * @returns {string}
 */
export function locationLabel (at) {
  if ('url' in at) return at.url;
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
        if (child.parent !== undefined && child.parent !== parent) {
          fail(`${locationLabel(relation.at)}: "${to}" has conflicting parents "${child.parent}" and "${parent}"`);
          // The row has room for one parent, so what the other one says is kept as dependencies.
          const childId = idOf(relation.to);
          for (const task of copiesByKey.get(fromToken) ?? []) {
            if (!task.deps.includes(childId)) task.deps.push(childId);
          }
          if (!tasksByKey.has(fromToken) && !child.deps.includes(parent)) child.deps.push(parent);
        } else {
          child.parent = parent;
        }
      }
    } else {
      assertNever(relation);
    }
  }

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
  const visited = new Set();
  /** @type {string[]|undefined} */
  let unreported;
  for (const start of blockers.keys()) {
    if (unreported) break;
    if (visited.has(start)) continue;
    // An explicit stack, since a long chain of tasks would exhaust the call stack.
    const path = [{ token: start, rest: (blockers.get(start) ?? []).values() }];
    const onPath = new Set([start]);
    for (let last = path.at(-1); last && !unreported; last = path.at(-1)) {
      const { done, value } = last.rest.next();
      if (done) {
        path.pop();
        onPath.delete(last.token);
        visited.add(last.token);
      } else if (onPath.has(value)) {
        const tokens = path.map(({ token }) => token);
        const cycle = tokens.slice(tokens.indexOf(value));
        if (!selfReported(cycle.map(member => declarationOrigins.get(member)))) unreported = cycle;
      } else if (!visited.has(value) && blockers.has(value)) {
        path.push({ token: value, rest: (blockers.get(value) ?? []).values() });
        onPath.add(value);
      }
    }
  }
  if (unreported) {
    const [first = ''] = unreported;
    fail(`combined graph cycle involving declaration "${tasksByKey.get(first)?.id ?? first}"`);
  }

  return {
    tasks,
    items,
    sourceKinds,
    coverage: snapshots.flatMap(snapshot => snapshot.coverage),
    diagnostics: snapshots.flatMap(snapshot => snapshot.diagnostics),
    warnings,
    compositionErrors,
    validation: { errors, warnings: validationWarnings, notices, fileCount },
    facts: snapshots.flatMap(snapshot => snapshot.facts),
  };
}
