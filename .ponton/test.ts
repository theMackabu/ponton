import { nodeTest } from 'ponton/recipes'

await nodeTest({ files: 'test/*.test.ts', coverage: true })
