import { TRACKER_DIR } from '../../schema.js';
import { readYaml } from '../../store.js';
import { lintTasks as lintYaml } from '../../validate.js';

/**
 * @param {string} root
 * @returns {Promise<Extract<import('../../extensions.js').SourceData, {kind:'graph'}>>}
 */
async function readGraph (root) {
  /** @type {string[]} */
  const warnings = [];
  const { files, notices, parseErrors, tasks } = await readYaml(root, message => warnings.push(message));
  const lint = lintYaml(files);
  return {
    kind: 'graph',
    tasks,
    warnings,
    validation: { errors: [...parseErrors, ...lint.errors], warnings: lint.warnings, notices, fileCount: files.length },
  };
}

/** @type {import('../../extensions.js').SourceExtension} */
const diarium = {
  name: 'Diarium',
  readSource: ({ root }) => readGraph(root),
  async lintTasks ({ root }) {
    const { validation } = await readGraph(root);
    return validation;
  },
  how () {
    return {
      covers: [
        `Reads the explicit task graph in ${TRACKER_DIR}/tasks/.`,
        'Uses task status, dependencies, and parent relationships to determine readiness.',
      ],
      limitations: [],
    };
  },
};

export default diarium;
