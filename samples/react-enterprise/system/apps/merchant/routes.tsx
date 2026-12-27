import { Route } from 'react-router-dom'
import { quoteRebates } from '@ops/rebates'
import { quoteInsurance } from '@ops/insurance'
import { quoteSettlement } from '@ops/settlement'
import { withPermission } from '@ops/kit'
import { useTenant } from '@ops/order'

function ClaimsPage() {
  const { contract, amount, year, region } = useTenant()
  return <span>{quoteRebates(contract, amount, year, region)}</span>
}
function InsurancePage() {
  const { contract, amount, year, region } = useTenant()
  return <span>{quoteInsurance(contract, amount, year, region)}</span>
}
function Payout() {
  const { contract, amount, year, region } = useTenant()
  return <span>{quoteSettlement(contract, amount, year, region)}</span>
}
export const PayoutPage = withPermission('settlement')(Payout)
export const routes = <>
  <Route path="/claims" element={<ClaimsPage />} />
  <Route path="/insurance" element={<InsurancePage />} />
  <Route path="/payout" element={<PayoutPage />} />
</>
