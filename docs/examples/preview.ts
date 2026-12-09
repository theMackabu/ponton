import { annotate, context, Gauge, Icons, run, stop, store } from 'ponton'
import { install } from 'ponton/recipes'

const deploy = new Gauge('Preview', { type: 'status', icon: Icons.Rocket })
const time = new Gauge('Deploy time', { type: 'duration', icon: Icons.Clock })

if (context.branch.name === 'main') {
  deploy.update({ state: 'skipped', color: 'gray', label: 'main deploys from the release job' })
  stop()
}

deploy.update({ state: 'pending' })
await install()
await run('npm run build', { label: 'Build' })

const started = Date.now()
const { stdout } = await run('npx vercel deploy --prebuilt --token "$VERCEL_TOKEN"', { label: 'Deploy', pipe: false })
const url = stdout.trim().split('\n').at(-1)!
await time.track({ value: Date.now() - started })

deploy.update({ state: 'pass', color: 'green', href: url, label: context.branch.name })
annotate({ icon: Icons.Eye, label: 'Preview', href: url })

const previous = await store.get<string>(`preview:${context.branch.name}`)
if (previous && previous !== url) annotate({ icon: Icons.Link, label: 'Previous preview', href: previous })
await store.set(`preview:${context.branch.name}`, url)
