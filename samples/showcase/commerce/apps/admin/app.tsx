import { Route } from 'react-router-dom'
import { discountedTotal } from '@market/pricing'
import { PaymentButton } from '../../packages/payments/PaymentButton'

const PriceDetail = () => <output>{discountedTotal(7500)}</output>
const OrdersPage = () => <PriceDetail />
const RefundPage = () => <PaymentButton label="Refund" />
const AuditPage = () => <h1>Audit log</h1>

export const routes = (
  <>
    <Route path="/orders" element={<OrdersPage />} />
    <Route path="/refund" element={<RefundPage />} />
    <Route path="/audit" element={<AuditPage />} />
  </>
)
