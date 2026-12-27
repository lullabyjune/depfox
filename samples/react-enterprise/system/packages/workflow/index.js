// The same review primitives are used in order entry, fulfilment and finance.
export function bounded(value, min, max) {
  return Math.max(min, Math.min(max, value))
}
export const gross = doc => doc.amount
export const unpaid = doc => doc.amount - doc.paid
export const residual = doc => doc.amount - doc.reserved
export const exposure = doc => doc.amount + doc.disputed
export const minimum = doc => doc.minimum
export const limit = doc => doc.limit
export const openPeriod = doc => !doc.locked
export const signed = doc => doc.signatures > 0
export const allocated = doc => doc.reserved > 0
export const regionAllowed = (doc, mask) => Boolean(mask & (1 << (doc.region % 8)))
export const valid = amount => Number.isSafeInteger(amount) && amount > 0
export const accepted = (amount, deduction) => Math.max(0, amount - deduction)
export const disputed = doc => doc.disputed
export const withheld = doc => doc.reserved
export const settled = doc => doc.paid
export const hold = doc => doc.locked ? doc.reserved : 0
export const journal = (amount, approved, code) => ({ amount, approved, code })
