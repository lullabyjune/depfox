import { Route } from 'react-router-dom'
const Button = () => null
const Page = () => <Button/>
function App() {
  const P = Page
  return <Route path="/orders" element={<P/>}/>
}
export const Root = () => <Route path="/" element={<App/>}/>
