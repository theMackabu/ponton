export interface JobContext {
  id: number
  name: string
  repo: string
  run: { id: number }
  branch: { name: string; sha: string }
  defaultBranch: string
}

export const context: JobContext = JSON.parse(process.env.PONTON_CONTEXT ?? '{}')
