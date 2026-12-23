import { Route } from 'react-router-dom'
import { discountedTotal as previewPrice } from '@market/pricing'
import { PayNow } from '@market/payments'

const DiscountPreview = () => <output>{previewPrice(9900)}</output>
const PromotionPage = () => <DiscountPreview />

export const routes = <Route path="/promotion" element={<PromotionPage />} />
