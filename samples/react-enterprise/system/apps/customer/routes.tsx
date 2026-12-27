import { Route } from 'react-router-dom'
import { SecuredOrder, DiscountPage, SummaryPage, AuditPage, ContractPage, CurrencyPage, PreviewPage, CustomPage } from './orders'
import { quoteFreight } from '@ops/freight'
import { useTenant } from '@ops/order'

function DeliveryPage() {
  const { contract, amount, year, region } = useTenant()
  return <span>{quoteFreight(contract, amount, year, region)}</span>
}
export const routes = <>
  <Route path="/orders" element={<SecuredOrder />} />
  <Route path="/discount" element={<DiscountPage />} />
  <Route path="/summary" element={<SummaryPage />} />
  <Route path="/audit" element={<AuditPage />} />
  <Route path="/fixed" element={<ContractPage />} />
  <Route path="/currency" element={<CurrencyPage />} />
  <Route path="/preview" element={<PreviewPage />} />
  <Route path="/custom" element={<CustomPage />} />
  <Route path="/delivery" element={<DeliveryPage />} />
</>
