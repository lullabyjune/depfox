import { Route } from 'react-router-dom'
import { discountedTotal, shippingFee } from '@market/pricing'
import { PayNow as Submit } from '@market/payments'

const CartSummary = () => <output>{discountedTotal(4900)}</output>
const CartPage = () => <CartSummary />

const OrderTotal = () => <output>{discountedTotal(4900)}</output>
function CheckoutPage() {
  return (
    <form>
      <OrderTotal />
      <Submit label="Pay now" />
    </form>
  )
}

const ShippingPage = () => <output>{shippingFee(4900)}</output>

export const routes = (
  <>
    <Route path="/cart" element={<CartPage />} />
    <Route path="/checkout" element={<CheckoutPage />} />
    <Route path="/shipping" element={<ShippingPage />} />
  </>
)
