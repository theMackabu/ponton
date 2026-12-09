import { annotate, run } from 'ponton';

const ant = `${process.env.HOME}/.ant/bin/ant`;

export default async () => {
  await run(`test -x ${ant} || curl -fsSL https://antjs.org/install | bash`, { label: 'Find ant' });
  await run(`${ant} install --frozen-lockfile`, { label: 'Install' });
  const { exitCode, output } = await run(`${ant} exec tsc --noEmit --pretty false`, { label: 'Typecheck', allowAnyCode: true });

  const errors = [...output.matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/gm)];
  for (const [, filename, line, code, message] of errors) {
    annotate({ color: 'red', label: code, description: message, filename, line: Number(line) });
  }
  if (exitCode !== 0) throw new Error(`${errors.length || 'Some'} type errors`);
};
