import { approvalTier } from '@ops/reviewdesk'

// Retry the approval after the carrier accepts its contractual share of the loss.
export function carrierAppeal(exposure: number, attempts: number): string {
  if (attempts <= 0) return 'claims committee'
  const credit = Math.min(exposure, 2500)
  return approvalTier(exposure - credit, attempts - 1)
}
