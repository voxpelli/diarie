import type { ExtensionPlugin } from 'diarie/extensions';

declare const tangled: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'readSnapshot'>>;

export default tangled;
