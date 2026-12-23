import { Route } from 'react-router-dom'
import { OrderPage, AuditPage } from './pages'
export const Routes = () => <>
  <Route path="/order" element={<OrderPage />} />
  <Route path="/audit" element={<AuditPage />} />
</>
