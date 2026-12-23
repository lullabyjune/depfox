import {Button as Save, Badge} from '@example/ui'
function OrderPage(){return <Save />}
function BadgePage(){return <Badge />}
export const routes = <>
  <Route path="/orders" element={<OrderPage/>} />
  <Route path="/badge" element={<BadgePage/>} />
</>
