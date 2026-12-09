export const Levels = ['notice', 'warning', 'error'] as const
export type Level = (typeof Levels)[number]
