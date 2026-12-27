import { escalate } from '@ops/recovery'

export function approvalTier(exposure: number, attempts = 2): string {
  if (exposure <= 25000) return 'case owner'
  return escalate(exposure, attempts)
}
