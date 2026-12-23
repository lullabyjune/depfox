import { Route } from 'react-router-dom'
const Button = () => null
const Page = () => <Button/>
function App() {
  const url = location.pathname, ok = location.hash
  return <Route path={url} element={ok ? <Page/> : null}/>
}
export const Root = () => <Route path="/" element={<App/>}/>
