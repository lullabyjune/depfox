import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import { javascript } from '@depfox/language-javascript'
import { registration, type Mount } from './registration.ts'

function routes(code: string) {
  const found: Mount[] = []
  const summary = javascript.analyzeFile('routes.tsx', code, (event) => {
    const mount = registration(event)
    if (mount) found.push(mount)
  })
  assert.deepEqual(summary.diagnostics, [])
  return found
}

await test('Router imports and a local Route with the same spelling stay distinct', () => {
  const source = `import { Route as R } from 'react-router'
import { Route as Other } from 'another-router'
const Route = () => null
const Home = () => null
const root = <>
  <Route path="/local" element={<Home/>}/>
  <Other path="/other" element={<Home/>}/>
  <R path="/home" element={<Home/>}/>
</>`
  expectValue('mount.registration', routes(source), [
    {
      at: { file: 'routes.tsx', line: 8, end: 8 },
      path: '/home',
      candidates: [{ offset: source.lastIndexOf('Home'), initializers: [] }],
    },
  ])
})

await test('Only the reads that initialize the registered alias belong to a mount', () => {
  const source = `const Page = () => null
function App() {
  const P = Page
  const Alias = P
  return <Route path="/home" component={Alias} extra={Alias}/>
}`
  const [mount] = routes(source)
  expectValue('mount.registration', mount?.candidates, [
    {
      offset: source.indexOf('Alias}'),
      initializers: [source.lastIndexOf('Page'), source.indexOf('P\n')],
    },
  ])
})

await test('Conditional branches retain render evidence, excluding the condition and ordinary props', () => {
  const source = `const root = <Route path="/maybe" element={ok ? <Page extra={value}/> : enabled && <Other/>}/>`
  const [mount] = routes(source)
  assert(mount)
  assert.equal(mount.path, undefined)
  expectValue(
    'mount.registration',
    mount.candidates.map((c) => c.offset),
    [source.indexOf('Page'), source.indexOf('Other')],
  )
})

await test('A later spread can invalidate the path or the component independently', () => {
  const source = `const root = <>
    <Route path="/path" {...props} element={<Page/>}/>
    <Route element={<Page/>} {...props} path="/element"/>
    <Route {...props} path="/known" element={<Page/>}/>
  </>`
  expectValue(
    'mount.registration',
    routes(source).map((m) => [m.path, m.candidates.length]),
    [
      [undefined, 1],
      [undefined, 1],
      ['/known', 1],
    ],
  )
})
