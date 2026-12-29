import type { Coverage, HowDescription, SourcePlugin } from 'diarie/extensions';

export type DueRequest = {
  name: 'due_todos'
  arguments: {
    limit: number
    offset: number
  }
};

export type Reminder = {
  id: number
  title: string
  term: string
  condition: string | null
  source: {
    file: string
    line: number
  }
};

export declare function readDue (
  client: { callTool: (request: DueRequest) => Promise<unknown> },
): Promise<Reminder[]>;

export declare function readDueResult (
  client: { callTool: (request: DueRequest) => Promise<unknown> },
): Promise<{ reminders: Reminder[], coverage: 'complete' | 'partial' }>;

/** Both a source and a contributor, so its methods ask only for what both are given. */
declare const liggare: Omit<SourcePlugin, 'how'> & {
  how(context: { root: string }): HowDescription
  contribute(context: {
    root: string
    version?: string | undefined
    signal?: AbortSignal | undefined
  }): Promise<{ due: Reminder[], coverage: Coverage[] }>
};

export default liggare;
