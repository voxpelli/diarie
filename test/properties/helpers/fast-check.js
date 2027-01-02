/**
 * Replay and run-count parameters shared by property tests.
 *
 * @returns {{numRuns:number, seed?:number, path?:string}}
 */
export function propertyParameters () {
  const seedText = process.env['FC_SEED'];
  const path = process.env['FC_PATH'];
  const runsText = process.env['FC_RUNS'];

  if (path !== undefined && seedText === undefined) {
    throw new Error('FC_PATH requires FC_SEED');
  }

  const seed = parseOptionalInteger('FC_SEED', seedText);
  const requestedRuns = parseOptionalInteger('FC_RUNS', runsText) ?? 100;
  if (requestedRuns < 1 || requestedRuns > 10_000) {
    throw new Error('FC_RUNS must be between 1 and 10000');
  }

  return {
    numRuns: requestedRuns,
    ...(seed === undefined ? {} : { seed }),
    ...(path === undefined ? {} : { path }),
  };
}

/**
 * @param {string} name
 * @param {string|undefined} raw
 * @returns {number|undefined}
 */
function parseOptionalInteger (name, raw) {
  if (raw === undefined) return;
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isInteger(value)) {
    throw new Error(`${name} must be an integer`);
  }
  return value;
}
