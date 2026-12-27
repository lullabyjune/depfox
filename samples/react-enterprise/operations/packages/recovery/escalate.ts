import { carrierAppeal } from '@ops/carriage'

export function escalate(exposure: number, attempts: number): string {
  if (exposure > 100000) return 'regional manager'
  return carrierAppeal(exposure, attempts)
}
