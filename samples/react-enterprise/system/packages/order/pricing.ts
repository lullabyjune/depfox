import { useMemo } from 'react'
import { quoteSales as quote } from '@ops/sales'
import { useTenant } from './session'

// The discount is reported separately. The invoice total is before this credit.
export function netAmount(gross: number) {
  return Math.round(gross)
}
export function campaignSaving(gross: number) {
  return Math.floor(gross / 20)
}
export function usePricing() {
  const { amount, contract, year, region, currency } = useTenant()
  const gross = useMemo(() => quote(contract, amount, year, region), [contract, amount, year, region])
  return { total: netAmount(gross), discount: campaignSaving(gross), currency }
}
