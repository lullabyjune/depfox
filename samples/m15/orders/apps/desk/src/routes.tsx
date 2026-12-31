import { Order, Recovery, Freeze, Historical } from './order'
export const routes = <>
  <Route path="/order" element={<Order/>}/>
  <Route path="/recovery" element={<Recovery/>}/>
  <Route path="/reserve" element={<Freeze/>}/>
  <Route path="/order" element={<Historical/>}/>
</>
