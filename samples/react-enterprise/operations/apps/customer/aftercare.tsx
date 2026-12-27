import { Route } from 'react-router-dom'
import { useTenant } from '@ops/order'
import { AmountCell, RenderAmount } from '@ops/kit'
import { refundPrincipal as refund, legacyCeiling } from '@ops/recovery'
import { returnFreight } from '@ops/carriage'
import { creditNoteAmount } from '@ops/legacy-returns'
import { useRefundCase } from '@ops/reviewdesk'
import { CustomerBadge } from '@ops/case-ui'

export function RefundQuotePage() {
  const order = useTenant()
  const principal = refund(order)
  return (
    <section>
      <CustomerBadge refund={principal} />
      <p>Refund <AmountCell cents={principal} /> of <AmountCell cents={order.amount} /></p>
    </section>
  )
}

export function PickupPage() {
  const order = useTenant()
  const fee = returnFreight(order)
  return <RenderAmount value={fee} render={cents => <AmountCell cents={cents} />} />
}

export function CasePage() {
  const { receipt: { id, currency }, payment } = useRefundCase()
  const { payable, charged: deduction } = payment
  return (
    <article>
      <h2>{id} · {currency}</h2>
      <CustomerBadge refund={payable} />
      <AmountCell cents={payable} />
      <small>After pickup deduction <AmountCell cents={deduction} /></small>
    </article>
  )
}

export function ReceiptPage() {
  const order = useTenant()
  return <output>{order.year}-{order.contract}: {creditNoteAmount(order)}</output>
}

export function HelpPage() {
  return <p>Keep the carrier receipt for 30 days.</p>
}

export const aftercareRoutes = <>
  <Route path="/refund/quote" element={<RefundQuotePage />} />
  <Route path="/refund/pickup" element={<PickupPage />} />
  <Route path="/refund/case" element={<CasePage />} />
  <Route path="/refund/receipt" element={<ReceiptPage />} />
  <Route path="/refund/help" element={<HelpPage />} />
</>
