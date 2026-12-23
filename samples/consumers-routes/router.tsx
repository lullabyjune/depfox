import {Route} from 'react-router-dom'
const Button = () => null
const Page = () => <Button/>
const Both = () => null
const Spread = () => null
const Fixed = () => null
const App = () => <>
  <Route path={url} element={<Page/>}/>
  <Route path="/inside" element={<Both/>}/>
  <Both/>
  <Route path="/unsafe" {...opts} element={<Spread/>}/>
  <Route {...opts} path="/fixed" element={<Fixed/>}/>
</>
const main = <Route path="/" element={<App/>}/>
