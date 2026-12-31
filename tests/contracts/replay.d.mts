import type { replay } from '@depfox/consumer-impact'
export function isolatedReplay(
  cli: string,
  snapshot: string,
  changes: string,
): ReturnType<typeof replay>
export function semantic(answer: unknown): ReturnType<typeof replay>
