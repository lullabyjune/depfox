import { Route } from 'react-router-dom'
import { Button } from './lib.js'
const Panel = () => <Button/>
export const Router = () => <Route path="/dashboard" element={<Panel/>}/>
