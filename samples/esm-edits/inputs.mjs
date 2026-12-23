export const router = "import { Route } from 'react-router-dom'\n"
export const tail =
  "\nconst Page=()=> <Render/>\nexport const App=()=> <Route path='/p' element={<Page/>}/>"
export const slot = (file, name) => ({ file, name, mode: 'export' })
export const line = (file, line) => ({ file, line, end: line })
export const decl = (file, name) => ({ file, name, mode: 'declaration' })
export const sorted = (xs) => [...xs].sort()
export const main =
  'export function Button(){}; export function Badge(){}; export default function Main(){}'
export const star = "export * from './main.js'"
export const other = 'export function Button(){}; export const Peer=1'
export const both = "export * from './a.js'\nexport * from './b.js'"
export const explicit = "export {Button} from './main.js'"
export const same = { 'a.js': star, 'b.js': explicit }
export const single = "import {Button as Render} from './bar.js'"
export const pair =
  router +
  "import {Button as B,Badge as C} from './bar.js'\nconst A=()=> <B/>\nconst Audit=()=> <C/>\nexport const Root=()=> <><Route path='/p' element={<A/>}/><Route path='/audit' element={<Audit/>}/></>"
export const pageRoutes =
  "export const App=()=> <><Route path='/p' element={<Page/>}/><Route path='/other' element={<Other/>}/></>"
export const b = decl('main.js', 'Button')
export const e = slot('bar.js', 'Button')
export const base = { 'main.js': main, 'screen.tsx': router + single + tail }
