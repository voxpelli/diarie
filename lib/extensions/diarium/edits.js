import { plainText } from '../../utils/plain-text.js';
import { DIARIUM_NAME } from './schema.js';

/** @import { Blocker, Disagreement } from '../../reconcile.js' */

/**
 * Only Diarium knows that these are YAML rows with status, deps and answered fields.
 *
 * @param {string} place
 * @param {Disagreement} disagreement
 * @param {Map<string,string>} revisions
 * @returns {string[]|undefined}
 */
export function diariumEdits (place, disagreement, revisions) {
  if (disagreement.provider !== DIARIUM_NAME) return;
  if (disagreement.kind === 'closed-early') {
    // An extension may add a relation even between two Diarium rows.
    const localIds = (/** @type {Blocker[]} */ blockers) => blockers
      .filter(({ via }) => via.length > 0 && via.every(({ provider }) => provider === DIARIUM_NAME))
      .map(other => plainText(other.id)).join(', ');
    const names = localIds(disagreement.waitsFor);
    const inside = localIds(disagreement.openChildren);
    return [
      `    If it is not done:        ${place}, status: pending`,
      ...(names ? [`    If it did not need them:  ${place}, deps: remove ${names}`] : []),
      ...(inside ? [`    If it is done without:    ${inside}, status: cancelled, or remove its parent`] : []),
    ];
  }
  const { evidence, unmatched = [] } = disagreement;
  const names = [...new Set(evidence.flatMap(({ at: said }) => {
    if ('revision' in said) return revisions.get(said.revision.toLowerCase()) ?? [];
    return 'url' in said ? said.url : [];
  }))];
  const answers = names.map(name => `'${name.replaceAll("'", "''")} <what is left>'`);
  const [old, ...others] = unmatched;
  return [
    `    If it is done:    ${place}, status: completed`,
    ...(old !== undefined && !others.length && names.length === 1
      ? [plainText(`    If that answer still holds:  ${place}, answered: change ${old.split(/\s/)[0]} to ${names[0]}`)]
      : []),
    // A claim in a file has no name to answer it by. It can be corrected where it stands.
    ...(answers.length ? [plainText(`    If work is left:  ${place}, add to answered: [${answers.join(', ')}]`)] : []),
  ];
}
