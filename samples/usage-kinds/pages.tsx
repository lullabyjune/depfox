import {Button as B, PairButton, amount, type Price} from './lib'
import {date, unused} from './lib/index'
const privateButton = ()=><B/>
const Twice = ()=><><B/><B/></>
const Pair = ()=><><PairButton/><Slot component={PairButton}/></>
const Shadow = (B: any) => <B/>
const Money = ()=><span>{amount}</span>
const Calendar = ()=><span>{date}</span>
const routes = <>
  <Route path="/money" element={<Money/>}/>
  <Route path="/calendar" element={<Calendar/>}/>
  <Route path="/pair" element={<Pair/>}/>
</>
const typed: Price = 1
