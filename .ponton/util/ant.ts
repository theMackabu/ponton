import { run } from 'ponton'

export const ant = `${process.env.HOME}/.ant/bin/ant`

export async function install() {
  await run(`test -x ${ant} || curl -fsSL https://antjs.org/install | bash`, {
    label: 'Find ant',
  })
  await run(`${ant} install --frozen-lockfile`, { label: 'Install' })
}
