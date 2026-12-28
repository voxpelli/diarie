import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isErrorWithCode } from '@voxpelli/typed-utils';

import { InputError } from '../../utils/errors.js';
import { readRoadmap } from './parse.js';

/** @type {import('../../extensions.js').SourceExtension} */
const roadmap = {
  name: 'roadmap',
  async readSource ({ root, source }) {
    let markdown;
    try {
      markdown = await readFile(resolve(root, source), 'utf8');
    } catch (err) {
      const code = isErrorWithCode(err) && err.code === 'ENOENT' ? 'ENOSOURCE' : 'EREAD';
      throw new InputError(`Cannot read ${source}: ${String(err)}`, undefined, code);
    }
    const items = readRoadmap(source, markdown);
    const errors = items.filter(item => !item.title).map(({ source }) => `${source.file}:${source.line}: empty checkbox`);
    return {
      items,
      tasks: [],
      warnings: errors,
      validation: { errors, warnings: [], notices: [], fileCount: 1 },
    };
  },
};

export default roadmap;
