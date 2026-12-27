import type { ReadSnapshot, Selector } from '@depfox/core'
export function verifyAnswer(
  snapshot: ReadSnapshot,
  answer: unknown,
  inputs?: readonly Selector[],
): void
