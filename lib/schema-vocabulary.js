// Tuple order is visible in filter help and the keys of statistics. Keep the
// tuples separate from the public Set views so reads never depend on mutable
// Set internals, even if a caller invokes Set.prototype methods directly.
export const PRIORITIES = Object.freeze(/** @type {const} */ ([
  'critical', 'high', 'medium', 'low', 'backlog',
]));

// Deferred work is postponed. It neither enters the ready queue nor
// satisfies a dependency, and appears as a stalled blocker.
export const STATUSES = Object.freeze(/** @type {const} */ ([
  'pending', 'in_progress', 'completed', 'failed', 'cancelled', 'deferred',
]));

export const TASK_TYPES = Object.freeze(/** @type {const} */ ([
  'decision', 'doc', 'milestone', 'task',
]));
