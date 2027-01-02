import { refundPrincipal, type RefundOrder } from '@ops/recovery'
import { coveredPickup, returnFreight } from '@ops/carriage'
/** @feat claim.budget 核算赔付 */
export function claimBudget(order: RefundOrder) {
  const principal = refundPrincipal(order)
  const freight = returnFreight(order)
  const subsidy = coveredPickup(order)
  const transfer = Math.max(0, principal - (freight - subsidy))
  return { principal, transfer, freight, subsidy, exposure: transfer + freight }
}
