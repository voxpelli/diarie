import type { ExtensionPlugin } from 'diarie/extensions';

export type ListRequest = {
  name: 'list_todos'
  arguments: {
    limit: number
    offset: number
  }
};

/** A comment in the code that Liggare has on file. */
export type Entry = {
  id: number
  title: string
  annotation?: string
  term: string
  condition: string | null
  isDue: boolean
  source: {
    file: string
    line: number
  }
};

export declare function readEntries (
  client: { callTool: (request: ListRequest) => Promise<unknown> },
): Promise<{ entries: Entry[], coverage: 'complete' | 'partial' }>;

/** Has both `readSnapshot()` and `contribute()`. */
declare const liggare: ExtensionPlugin & Required<Pick<ExtensionPlugin, 'readSnapshot' | 'contribute'>>;

export default liggare;
