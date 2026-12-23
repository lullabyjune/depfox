import {Route} from 'react-router-dom'
const Button = () => null
function Alias() {
  const C = Button
  return <C/>
}
const routes = <Route path="/alias" element={<Alias/>}/>
