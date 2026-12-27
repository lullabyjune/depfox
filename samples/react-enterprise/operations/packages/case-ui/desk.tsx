import { memo, type ComponentType } from 'react'
import { ReviewProvider } from '@ops/reviewdesk'
import { useTenant } from '@ops/order'

export function withReviewDesk(Screen: ComponentType) {
  return memo(function OpenReview() {
    const { contract } = useTenant()
    return <ReviewProvider key={contract}><Screen /></ReviewProvider>
  })
}
