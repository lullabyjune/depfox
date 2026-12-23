import { Route as R } from 'react-router-dom'
import { Page } from './page'
const Panel = () => null
function App() {
  const P = Page
  const Alias = P
  return <>
    <R path="/orders" element={<Alias/>}/>
    <R path="/archive" component={P}/>
    <Panel value={Alias}/>
  </>
}
export const Root = () => <R path="/" element={<App/>}/>
