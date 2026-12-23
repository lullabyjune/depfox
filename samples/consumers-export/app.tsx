import {Route} from 'react-router-dom'
import {Button} from './barrel'
import {Action} from './source'
const Public = () => <Button/>
const Bypass = () => <Action/>
const routes = <>
  <Route path="/public" element={<Public/>}/>
  <Route path="/direct" element={<Bypass/>}/>
</>
