import { quoteSales } from '@ops/sales'

export type RefundOrder = {
  amount: number
  contract: number
  region: number
  year: number
}

// Old wholesale accounts can still issue adjustments after the return window.
export function refundPrincipal(order: RefundOrder) {
  const { amount, contract, year, region } = order
  const approved = quoteSales(contract, amount, year, region)
  const restocking = year < 2019 ? Math.ceil(amount / 20) : 0
  return Math.max(0, Math.min(amount, approved) - restocking)
}
/** @feat refund.batch 批量退款预留 */
export function reserveBatch(returns: RefundOrder[]) {
  return returns.reduce((cents, order) => cents + refundPrincipal(order), 0)
}
/** @feat refund.tax 退税核算 */
export function taxCredit(order: RefundOrder, basisPoints: number) {
  return Math.floor(refundPrincipal(order) * basisPoints / (10000 + basisPoints))
}

// The archive importer retains the old override signature, not its calculation.
export function manualOverride(amount: number, reason: string) {
  if (!reason.trim()) throw new Error('Missing adjustment reason')
  return { amount, reason }
}

export function legacyCeiling(order: RefundOrder) {
  return Math.min(50000, order.amount)
}
