import type { ExtensionPlugin } from 'diarie/extensions';

declare const archiveCheck: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'how' | 'lintTasks'>>;

export default archiveCheck;
