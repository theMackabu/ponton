export interface JobContext {
  id: number
  name: string
  repo: string
  run: { id: number }
  branch: { name: string; sha: string }
  defaultBranch: string
  inputs: Record<string, string>
}

export const context: JobContext = { inputs: {}, ...JSON.parse(process.env.PONTON_CONTEXT ?? '{}') }

export const inputs = context.inputs
