import type { ExtensionPlugin } from 'diarie/extensions';

declare const git: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'contribute'>>;

export default git;
