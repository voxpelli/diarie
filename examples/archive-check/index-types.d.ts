import type { ContributorContext, ExtensionPlugin } from 'diarie/extensions';

export declare function archiveErrors (items: ContributorContext['items']): string[];

declare const archiveCheck: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'how' | 'lintTasks'>>;

export default archiveCheck;
