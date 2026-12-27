import { Route } from 'react-router-dom'
import { useTenant } from '@ops/order'
import { AmountCell, withAudit, withPermission } from '@ops/kit'
import { claimBudget, useDecision } from '@ops/reviewdesk'
import { reserveBatch } from '@ops/recovery'
import type { manualOverride } from '@ops/recovery'
import { returnFreight } from '@ops/carriage'
import { MerchantBadge, withReviewDesk } from '@ops/case-ui'

export function QueuePage() {
  const order = useTenant()
  const { exposure } = claimBudget(order)
  return <article><MerchantBadge exposure={exposure} /><AmountCell cents={exposure} /></article>
}

export function DispatchPage() {
  const order = useTenant()
  const charge = returnFreight(order)
  return <button disabled={charge > order.amount}>Schedule pickup for {charge} cents</button>
}

export function ReviewPanel() {
  const { route, state, debit, actions: { canApprove, canDecline }, dispatch, submit } = useDecision()
  const { liability, reason, outcome } = state
  return (
    <section>
      <h2>{route}</h2>
      <MerchantBadge exposure={debit} />
      <AmountCell cents={debit} />
      <fieldset disabled={outcome !== 'pending'}>
        <label>
          <input type="checkbox" checked={liability === 'merchant'}
            onChange={e => dispatch({ type: 'assign', liability: e.target.checked ? 'merchant' : 'buyer' })}
          />
          Charge merchant
        </label>
        <textarea value={reason} onChange={e => dispatch({ type: 'explain', reason: e.target.value })} />
        <button disabled={!canApprove} onClick={() => submit('approved')}>Approve</button>
        <button disabled={!canDecline} onClick={() => submit('declined')}>Decline</button>
      </fieldset>
      <output>{outcome}</output>
    </section>
  )
}

export const ProtectedReview = withPermission('settlement')(withAudit(withReviewDesk(ReviewPanel)))

export function RefundBatchPage() {
  const order = useTenant()
  const nextContract = { ...order, contract: (order.contract + 1) % 128 }
  const reserved = reserveBatch([order, nextContract])
  return <p>Batch hold <AmountCell cents={reserved} /></p>
}

type ArchivedCredit = ReturnType<typeof manualOverride>

export function ArchivePage() {
  const historical: ArchivedCredit = { amount: 3800, reason: 'Damaged carton' }
  const claimBudget = (credit: ArchivedCredit) => credit.amount
  return <p>{historical.reason} · {claimBudget(historical)}</p>
}

export const operationsRoutes = <>
  <Route path="/ops/queue" element={<QueuePage />} />
  <Route path="/ops/dispatch" element={<DispatchPage />} />
  <Route path="/ops/review" element={<ProtectedReview />} />
  <Route path="/ops/batch" element={<RefundBatchPage />} />
  <Route path="/ops/archive" element={<ArchivePage />} />
</>
