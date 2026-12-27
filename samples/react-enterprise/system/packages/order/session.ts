import { createContext, useContext } from 'react'

export const Session = createContext({
  currency: 'CNY', region: 7, contract: 42, year: 2026, amount: 50000,
  permitted: ['orders', 'settlement'], field: 'total' as 'total' | 'discount',
})
export function useTenant() {
  return useContext(Session)
}
