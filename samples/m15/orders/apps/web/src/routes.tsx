import { Order, Shipping, Audit } from './order'
export const routes = <>
  <Route path="/order" element={<Order/>}/>
  <Route path="/shipping" element={<Shipping/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>
