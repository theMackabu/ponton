export class StopSignal extends Error {
  code: number;
  constructor(code: number) {
    super(`stop(${code})`);
    this.name = 'StopSignal';
    this.code = code;
  }
}

export function stop(code = 0): never {
  throw new StopSignal(code);
}
