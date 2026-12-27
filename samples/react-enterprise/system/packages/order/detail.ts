import { usePricing } from './pricing'
import { useTenant } from './session'

export function useOrderDetail() {
  const quote = usePricing()
  const { total: amount, ...credits } = quote
  const { region, contract } = useTenant()
  return { id: region + '-' + contract, price: { ...credits, total: amount } }
}
