import { InputError } from '../utils/errors.js';

/** @import { AnyFlags, TypedFlags } from 'peowly' */

export const extensionFlags = /** @satisfies {AnyFlags} */ ({
  extension: { type: 'string', multiple: true, description: 'Select an extension: hello-world, or a package as foo or diarie-foo (repeatable)' },
  extensions: { type: 'boolean', 'default': true, description: 'Load configured extensions' },
});

/**
 * @param {TypedFlags<typeof extensionFlags>} flags
 * @returns {string[]|undefined}
 */
export function selectExtensions (flags) {
  if (!flags.extensions && flags.extension?.length) {
    throw new InputError('Conflicting extension flags', undefined, 'EUSAGE');
  }
  return flags.extensions ? flags.extension : [];
}
