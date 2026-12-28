import { assertNever } from './extensions-contract.js';

/** @import { GlobalId } from './schema.js' */
/** @import { ChecklistItem, LintResult, Task } from './extensions.js' */
/** @import { Coverage, Fact, FactKey, RelationFact, Snapshot, SnapshotDiagnostic, SourceSpan } from './extensions-contract-types.d.ts' */

/**
 * @param {FactKey} key
 * @returns {string}
 */
function keyId (key) {
  return `${key.namespace}/${key.id}`;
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
  const tasksById = new Map();
  /** @type {Map<string,SourceSpan>} */
  const declarationSpans = new Map();
  /** @type {ChecklistItem[]} */
  const items = [];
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
  const ambiguousIds = new Set();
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
          const id = keyId(fact.key);
          if (tasksById.has(id) || ambiguousIds.has(id)) {
            const first = declarationSpans.get(id);
            errors.push(`${fact.at.file}: duplicate declaration "${id}"${first ? ` (first at ${first.file})` : ''}`);
            tasksById.delete(id);
            ambiguousIds.add(id);
            continue;
          }
          tasksById.set(id, {
            id: /** @type {GlobalId} */ (id),
            ...fact.payload,
            deps: [],
          });
          declarationSpans.set(id, fact.at);

          break;
        }
        case 'observation':
          if (!sourceKinds.includes('checklist')) sourceKinds.push('checklist');
          items.push({
            ...fact.payload,
            source: sourceAt(fact.at),
            ...(fact.about && { about: keyId(fact.about) }),
          });

          break;

        case 'relation':
          relations.push(fact);

          break;

        default:
          assertNever(fact);
      }
    }
  }

  for (const relation of relations) {
    if (relation.relation === 'links-to') continue;
    const from = tasksById.get(keyId(relation.from));
    const to = keyId(relation.to);
    if (!from) {
      const missing = keyId(relation.from);
      errors.push(`${relation.at.file}: ${relation.relation} relation references missing declaration "${missing}"`);
      continue;
    }
    if (relation.relation === 'depends-on') {
      if (!from.deps.includes(/** @type {GlobalId} */ (to))) {
        from.deps.push(/** @type {GlobalId} */ (to));
      }
      if (!tasksById.has(to)) {
        errors.push(`${relation.at.file}: ${relation.relation} relation references missing declaration "${to}"`);
      }
    } else if (relation.relation === 'contains') {
      const child = tasksById.get(keyId(relation.to));
      if (child) child.parent = from.id;
      else errors.push(`${relation.at.file}: ${relation.relation} relation references missing declaration "${to}"`);
    } else {
      assertNever(relation);
    }
  }

  if (snapshots.length > 1) {
    /** @type {Map<string,string[]>} */
    const blockers = new Map([...tasksById].map(([id, task]) => [
      id,
      [...task.deps].map(String),
    ]));
    for (const task of tasksById.values()) {
      if (task.parent && blockers.has(task.parent)) {
        const children = blockers.get(task.parent);
        if (children) children.push(task.id);
      }
    }
    /** @type {Set<string>} */
    const visiting = new Set();
    /** @type {Set<string>} */
    const visited = new Set();
    /**
     * @param {string} id
     * @returns {string|undefined}
     */
    const visit = id => {
      if (visiting.has(id)) return id;
      if (visited.has(id)) return;
      visiting.add(id);
      for (const blocker of blockers.get(id) ?? []) {
        if (!blockers.has(blocker)) continue;
        const cycle = visit(blocker);
        if (cycle) return cycle;
      }
      visiting.delete(id);
      visited.add(id);
    };
    for (const id of blockers.keys()) {
      const cycle = visit(id);
      if (cycle) {
        errors.push(`combined graph cycle involving declaration "${cycle}"`);
        break;
      }
    }
  }

  return {
    tasks: [...tasksById.values()],
    items,
    sourceKinds,
    coverage: snapshots.flatMap(snapshot => snapshot.coverage),
    diagnostics: snapshots.flatMap(snapshot => snapshot.diagnostics),
    warnings,
    validation: { errors, warnings: validationWarnings, notices, fileCount },
    facts: snapshots.flatMap(snapshot => snapshot.facts),
  };
}
