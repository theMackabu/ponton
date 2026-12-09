import { chmodSync, cpSync } from 'node:fs'

cpSync('packages', 'dist', { recursive: true, filter: (source) => !source.endsWith('.ts') })
chmodSync('dist/ponton/cli.js', 0o755)
