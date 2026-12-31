import { subtotal as price, freight, auditTax, auditNumber, reserve } from './public'
import { retry } from './retry'

const net = (units: number) => price(units) - 1
const gross = (units: number) => price(units) + 1

export function settle(units: number, attempts: number): number {
  if (attempts > 0) return retry(units, attempts - 1)
  return (net(units) + gross(units)) / 2
}
export const quote = () => freight(2)
export const hold = () => reserve()
export const receipt = () => auditTax(auditNumber())
