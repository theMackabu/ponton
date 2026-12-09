import { install, oxfmt } from 'ponton/recipes'

await install()
await oxfmt({ fix: 'ant run format' })
