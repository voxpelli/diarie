import { InputError } from '../utils/errors.js';

export const extensionFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  extension: { type: 'string', multiple: true, description: 'Select a registered extension (repeatable)' },
  'no-extensions': { type: 'boolean', description: 'Ignore configured extensions' },
});

/**
 * @param {import('peowly').TypedFlags<typeof extensionFlags>} flags
 * @returns {string[]|undefined}
 */
export function selectExtensions (flags) {
  if (flags['no-extensions'] && flags.extension?.length) {
    throw new InputError('Conflicting extension flags', undefined, 'EUSAGE');
  }
  return flags['no-extensions'] ? [] : flags.extension;
}
