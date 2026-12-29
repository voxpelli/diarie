import type { ExtensionPlugin } from 'diarie/extensions';

declare const github: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'readSnapshot'>>;

export default github;
