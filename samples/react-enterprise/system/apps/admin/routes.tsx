import { Route } from 'react-router-dom'
import { quoteDuties } from '@ops/duties'
import { quoteCredit } from '@ops/credit'
import { quoteReturns } from '@ops/returns'
import { useTenant } from '@ops/order'

function StatementPage() {
  const { contract, amount, year, region } = useTenant()
  return <output>{quoteDuties(contract, amount, year, region)}</output>
}
function CreditPage() {
  const { contract, amount, year, region } = useTenant()
  return <output>{quoteCredit(contract, amount, year, region)}</output>
}
function ReturnsPage() {
  const { contract, amount, year, region } = useTenant()
  return <output>{quoteReturns(contract, amount, year, region)}</output>
}
export const routes = <>
  <Route path="/statement" element={<StatementPage />} />
  <Route path="/credit" element={<CreditPage />} />
  <Route path="/returns" element={<ReturnsPage />} />
</>
