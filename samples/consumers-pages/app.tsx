import { Route } from 'react-router-dom'
const A = () => null
const B = () => null
const Unused = () => null
const Home = () => <A/>
const Lost = () => <B/>
const Other = () => null
const App = () => <>
  <Route path="/home" element={<Home/>}/>
  <Route path="/landing" element={<Home/>}/>
  <Route path="/other" element={<Other/>}/>
</>
const router = <Route path="/" element={<App/>}/>
