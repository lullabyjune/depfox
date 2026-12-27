import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react'

type ReviewState = {
  revision: number
  reason: string
  liability: 'buyer' | 'merchant'
  outcome: 'pending' | 'approved' | 'declined'
}

type Decision =
  | { type: 'explain', reason: string }
  | { type: 'assign', liability: ReviewState['liability'] }
  | { type: 'submit', revision: number, outcome: 'approved' | 'declined' }

const pending: ReviewState = {
  revision: 0, reason: '', liability: 'merchant', outcome: 'pending',
}

export function reduceReview(state: ReviewState, action: Decision): ReviewState {
  if (state.outcome !== 'pending') return state
  const revision = state.revision + 1
  switch (action.type) {
    case 'assign':
      return { ...state, liability: action.liability, revision }
    case 'explain':
      return { ...state, reason: action.reason, revision }
    case 'submit':
      if (action.revision !== state.revision) return state
      if (action.outcome === 'declined' && !state.reason.trim()) return state
      return { ...state, outcome: action.outcome, revision }
  }
}

const ReviewContext = createContext<{
  state: ReviewState
  dispatch: Dispatch<Decision>
} | null>(null)
const ReviewValue = ReviewContext.Provider
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reduceReview, pending)
  return <ReviewValue value={{ state, dispatch }}>{children}</ReviewValue>
}

export function useReviewState() {
  const context = useContext(ReviewContext)
  if (!context) throw new Error('A review must be opened in the claims desk')
  return context
}

export function selectActions(state: ReviewState) {
  const frozen = state.outcome !== 'pending'
  return { canApprove: !frozen, canDecline: !frozen && Boolean(state.reason.trim()) }
}
