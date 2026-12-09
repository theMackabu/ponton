import { annotate, run } from 'ponton';

const env = { PATH: `${process.env.HOME}/.ant/bin:${process.env.PATH}` };

export default async () => {
  await run('command -v ant >/dev/null || curl -fsSL https://antjs.org/install | bash', { label: 'Find ant', env });
  await run('ant install --frozen-lockfile', { label: 'Install', env });
  const { exitCode, output } = await run('ant exec tsc --noEmit --pretty false', { label: 'Typecheck', env, allowAnyCode: true });

  const errors = [...output.matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/gm)];
  for (const [, filename, line, code, message] of errors) {
    annotate({ color: 'red', label: code, description: message, filename, line: Number(line) });
  }
  if (exitCode !== 0) throw new Error(`${errors.length || 'Some'} type errors`);
};
