export class Failure extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Failure'
  }
}

export function fail(message: string): never {
  throw new Failure(message)
}
