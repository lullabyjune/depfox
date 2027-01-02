import { useCallback, useMemo } from 'react'
import { useTenant } from '@ops/order'
import { claimBudget } from './budget'
import { approvalTier } from './tier'
import { selectActions, useReviewState } from './state'

export function useClaimLedger() {
  const { amount, contract, region, year, currency } = useTenant()
  const estimate = useMemo(
    () => claimBudget({ amount, contract, region, year }),
    [amount, contract, region, year]
  )
  return { receipt: { id: [region, year, contract].join('-'), currency }, estimate }
}
/** @feat refund.statement 退款明细 */
export function useRefundCase() {
  const ledger = useClaimLedger()
  const { estimate: amounts, receipt } = ledger
  const { freight: transport, subsidy, transfer: payable, ...reserve } = amounts
  return { receipt, payment: { payable, charged: transport - subsidy }, reserve }
}
/** @feat review.decision 复核决策 */
export function useDecision() {
  const { state, dispatch } = useReviewState()
  const { payment, reserve } = useRefundCase()
  const { liability, revision } = state
  const debit = liability === 'merchant' ? reserve.exposure : payment.payable
  const route = approvalTier(debit)
  const submit = useCallback((outcome: 'approved' | 'declined') => {
    dispatch({ type: 'submit', revision, outcome })
  }, [revision, dispatch])
  return { state, route, debit, actions: selectActions(state), submit, dispatch }
}
