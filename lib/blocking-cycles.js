/**
 * A blocker downstream of a cycle can survive a topological sort without
 * belonging to the cycle. Work within strongly connected components instead.
 * Kosaraju's two walks use explicit stacks so long backlogs remain safe.
 *
 * @template {string} Id
 * @template Edge
 * @param {ReadonlyMap<Id,ReadonlyMap<Id,Edge>>} graph
 * @returns {Generator<Set<Id>>}
 */
function * components (graph) {
  /** @type {Map<Id,Id[]>} */
  const incoming = new Map([...graph.keys()].map(id => [id, []]));
  /** @type {Set<Id>} */
  const visited = new Set();
  /** @type {Id[]} */
  const finished = [];
  for (const [start, edges] of graph) {
    if (visited.has(start)) continue;
    visited.add(start);
    const stack = [{ id: start, rest: edges.keys() }];
    for (let frame = stack.at(-1); frame; frame = stack.at(-1)) {
      const next = frame.rest.next();
      if (next.done) {
        finished.push(frame.id);
        stack.pop();
        continue;
      }
      const id = next.value;
      incoming.get(id)?.push(frame.id);
      if (visited.has(id)) continue;
      const targets = graph.get(id);
      if (targets) {
        visited.add(id);
        stack.push({ id, rest: targets.keys() });
      }
    }
  }

  for (const start of finished.toReversed()) {
    if (!visited.delete(start)) continue;
    const group = new Set([start]);
    for (const id of group) {
      for (const from of incoming.get(id) ?? []) {
        if (visited.delete(from)) group.add(from);
      }
    }
    if (group.size > 1 || graph.get(start)?.has(start)) yield group;
  }
}

/**
 * @template Id,Edge
 * @typedef {{from:Id,to:Id,edge:Edge}} Step
 */

/**
 * Trace one closed path per component. Start on an edge the caller needs
 * reported, then follow a shortest path back. A source may already have
 * reported a local cycle, but it cannot have checked another source's edges.
 *
 * @template {string} Id
 * @template Edge
 * @param {ReadonlyMap<Id,ReadonlyMap<Id,Edge>>} graph
 * @param {(edge:Edge) => boolean} [include]
 * @returns {Generator<[Step<Id,Edge>, ...Array<Step<Id,Edge>>]>}
 */
export function * blockingCycles (graph, include = () => true) {
  /**
   * @param {Set<Id>} group
   * @returns {Step<Id,Edge>|undefined}
   */
  const pickEdge = group => {
    for (const from of [...group].toSorted()) {
      for (const [to, edge] of graph.get(from) ?? []) {
        if (group.has(to) && include(edge)) return { from, to, edge };
      }
    }
  };

  for (const group of components(graph)) {
    const first = pickEdge(group);
    if (!first) continue;
    /** @type {Map<Id,Step<Id,Edge>>} */
    const reached = new Map();
    const queue = new Set([first.to]);
    for (const from of queue) {
      if (from === first.from) break;
      for (const [to, edge] of graph.get(from) ?? []) {
        if (group.has(to) && !queue.has(to)) {
          reached.set(to, { from, to, edge });
          queue.add(to);
        }
      }
    }
    /** @type {Array<Step<Id,Edge>>} */
    const path = [];
    for (let step = reached.get(first.from); step; step = reached.get(step.from)) path.push(step);
    yield [first, ...path.toReversed()];
  }
}
