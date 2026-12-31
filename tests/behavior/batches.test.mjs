import assert from 'node:assert/strict'
import { test, expectValue } from '../contracts/scenario.mjs'
import { fixture, impact } from './project.mjs'

test('B02 · shared evidence is counted once across declaration and export selectors', () => {
  const file = 'ledger.ts'
  const graph = fixture({
    [file]: 'export const load = () => ({ cents: 100 })\nexport const label = () => "USD"',
    'view.tsx': `import {load, label} from './ledger'
function Bill({first, last}) {
  const row = load()
  return <span>{row[first]} {row[last]} {label()}</span>
}
const root = <Route path="/bill" element={<Bill/>}/>`,
  })
    .snapshot()
    .read()
  const change = { file, name: 'load', mode: 'declaration' }
  const alias = { ...change, mode: 'export' }
  const inputs = [change, alias, { file, name: 'label' }, alias]
  const sites = (issues) => issues.map((d) => [d.file, d.line, d.code])
  const two = Array.from({ length: 2 }, () => ['view.tsx', 4, 'member-widened'])
  for (const order of [inputs, inputs.toReversed()]) {
    const result = impact(graph, order)
    expectValue('impact.sites', sites(result.widened), two)
    expectValue('impact.sites', sites(result.diagnostics), two)
    expectValue(
      'impact.sites',
      result.origins.map((o) => [o.input, o.status, sites(o.diagnostics)]),
      order.map((s) => (s.name === 'load' ? [s, 'incomplete', two] : [s, 'matched', []])),
    )
    assert.deepEqual(result.pages, ['/bill'])
  }
})

test('B01 · partial convergence, duplicate and unknown inputs retain independent explanations', () => {
  const file = 'screen.tsx'
  const g = fixture({
    [file]: [
      "import {Route} from 'react-router-dom'",
      'const A=()=>null',
      'const B=()=>null',
      'const Shared=()=> <><A/><B/></>',
      'const Home=()=> <A/>',
      'const Cart=()=> <Shared/>',
      'const Unused=()=>null',
      "const Root=()=> <><Route path='/cart' element={<Cart/>}/><Route path='/' element={<Home/>}/></>",
    ].join('\n'),
  })
    .snapshot()
    .read()
  const inputs = ['A', 'B', 'Unused', 'B', 'Unknown', 'Out'].map((name) => ({
    file: name === 'Out' ? 'absent.ts' : file,
    name,
  }))
  const expected = {
    A: ['matched', ['/', '/cart'], []],
    B: ['matched', ['/cart'], []],
    Unused: ['zero', [], []],
    Unknown: ['incomplete', [], ['unknown-symbol']],
    Out: ['out-of-scope', [], ['outside-snapshot']],
  }
  for (const order of [inputs, [...inputs].reverse()]) {
    const hit = impact(g, order)
    assert.equal(hit.status, 'incomplete')
    expectValue('impact.pages', hit.pages, ['/', '/cart'])
    assert.deepEqual(hit.diagnostics.map((d) => d.code).sort(), [
      'outside-snapshot',
      'unknown-symbol',
    ])
    expectValue(
      'impact.inputs',
      hit.origins.map((o) => o.input),
      order,
    )
    for (const origin of hit.origins) {
      assert.deepEqual(
        [origin.status, origin.pages, origin.diagnostics.map((d) => d.code)],
        expected[origin.input.name],
      )
      const single = impact(g, [origin.input])
      assert.deepEqual(paths(hit, origin), paths(single, single.origins[0]))
    }
    const explanations = hit.paths.map(({ mount, path }) => [
      mount.data.path,
      path.map((node) => node.symbol.name),
      path.slice(1).map((node) => node.via.line),
    ])
    assert.deepEqual(explanations.sort(), [
      ['/', ['A', 'Home'], [5]],
      ['/cart', ['A', 'Shared', 'Cart'], [4, 6]],
      ['/cart', ['B', 'Shared', 'Cart'], [4, 6]],
    ])
  }
})
// IDs address the enclosing result. Resolve both sides before comparing their evidence.
const paths = (result, { pathIds, featurePathIds, ...item }) => ({
  ...item,
  paths: pathIds.map((i) => result.paths[i]),
  featuresEvidence: featurePathIds.map((i) => result.featurePaths[i]),
})
