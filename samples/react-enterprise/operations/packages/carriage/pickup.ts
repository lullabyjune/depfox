import { quoteFreight } from '@ops/freight'
import { refundPrincipal, type RefundOrder } from '@ops/recovery'

export function returnFreight(order: RefundOrder) {
  const { contract, amount, year, region } = order
  const quoted = quoteFreight(contract, amount, year, region)
  return Math.min(quoted, Math.ceil(amount * 0.08))
}

// A merchant covers half the pickup on a partial refund and all of it on a full return.
export function coveredPickup(order: RefundOrder) {
  const principal = refundPrincipal(order)
  if (principal === 0) return 0
  const freight = returnFreight(order)
  return principal === order.amount ? freight : Math.floor(freight / 2)
}
