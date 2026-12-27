export function expectValue(key: string, actual: unknown, expected: unknown): void
export function expectFailure(key: string, run: () => unknown, reason: RegExp): void
export function test(name: string, run: () => void | Promise<void>): Promise<void>
