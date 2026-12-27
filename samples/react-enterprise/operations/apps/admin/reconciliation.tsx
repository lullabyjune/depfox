import { Route } from 'react-router-dom'
import { useTenant } from '@ops/order'
import { AmountCell } from '@ops/kit'
import { taxCredit } from '@ops/recovery'
import { returnFreight } from '@ops/carriage'
import { approvalTier, claimBudget } from '@ops/reviewdesk'

export function ReconcilePage() {
  const order = useTenant()
  const { transfer: payout, freight, exposure: reserved } = claimBudget(order)
  return (
    <table>
      <thead><tr><th>Refund</th><th>Carrier</th><th>Variance</th></tr></thead>
      <tbody><tr>
        <td><AmountCell cents={payout} /></td>
        <td><AmountCell cents={freight} /></td>
        <td><AmountCell cents={reserved - freight - payout} /></td>
      </tr></tbody>
    </table>
  )
}

export function CarrierPage() {
  const order = useTenant()
  const charge = returnFreight(order)
  return <p>Carrier accrual, depot {order.region}: <AmountCell cents={charge} /></p>
}

export function TaxPage() {
  const order = useTenant()
  const rate = order.year < 2019 ? 1600 : 1300
  return <p>Input tax reversal <AmountCell cents={taxCredit(order, rate)} /></p>
}

export function EscalationPage() {
  const order = useTenant()
  const { exposure } = claimBudget(order)
  return <p>Final reviewer after carrier appeal: {approvalTier(exposure, 1)}</p>
}

export function DisputeLogPage() {
  const { contract, year } = useTenant()
  return <a href={`/downloads/archive/${year}/${contract}.csv`}>Download adjustments</a>
}

export const reconciliationRoutes = <>
  <Route path="/finance/reconcile" element={<ReconcilePage />} />
  <Route path="/finance/carriers" element={<CarrierPage />} />
  <Route path="/finance/tax" element={<TaxPage />} />
  <Route path="/finance/escalations" element={<EscalationPage />} />
  <Route path="/finance/history" element={<DisputeLogPage />} />
</>
