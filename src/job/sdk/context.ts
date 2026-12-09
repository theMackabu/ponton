export interface JobContext {
  id: number;
  name: string;
  repo: string;
  run: { id: number };
  branch: { name: string; sha: string };
}

export type Task = (ctx: JobContext) => unknown | Promise<unknown>;

export type Job = Task | Task[];

export const context: JobContext = JSON.parse(process.env.PONTON_CONTEXT ?? '{}');
