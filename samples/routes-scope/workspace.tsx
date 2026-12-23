import { Route } from 'react-router-dom'
import { Button } from '@sample/ui'
const Panel = () => <Button/>
export const Router = () => <Route path="/dashboard" element={<Panel/>}/>
