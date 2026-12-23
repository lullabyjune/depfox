export type Files = Record<string, string>
export type Issue = [file: string, line: number, code: string]
export type Origin = [file: string, exported: string]
export type Outcome = 'A' | 'B' | 'C' | 'missing' | 'ambiguous' | 'unknown' | Origin

export type Example = {
  id: string
  title?: string
  files: Files
  query: string
  read: string
  tag: string | null
  expected: Outcome
  // Line numbers of all contributing re-exports in bar.js for a resolved name.
  forwards: number[]
  issues?: Issue[]
  mixed?: boolean
  isolated?: boolean
}

export function screen(c: Example) {
  if (c.title) {
    const source = [
      "import { Route } from 'react-router-dom'",
      c.read,
      'const Page=()=> <Render/>',
      "export const App=()=> <Route path='/p' element={<Page/>}/>",
    ]
    return { ...c.files, 'screen.tsx': source.join('\n') }
  }
  const peer = c.mixed ? '' : "import {Peer as Badge} from './peer.js'"
  const use = c.tag ? '<' + c.tag + '/>' : 'null'
  const source = [
    "import {Route} from 'react-router-dom'",
    c.read,
    peer,
    'const Page=()=> ' + use,
    'const Audit=()=> <Badge/>',
    "export const App=()=> <><Route path='/" +
      c.id +
      "' element={<Page/>}/><Route path='/peer-" +
      c.id +
      "' element={<Audit/>}/></>",
  ]
  const files: Files = { ...c.files, 'screen.tsx': source.join('\n') }
  if (peer) files['peer.js'] = 'export function Peer(){}'
  return files
}
