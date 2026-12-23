import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture, impact } from './project.mjs'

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
    assert.deepEqual(hit.pages, ['/', '/cart'])
    assert.deepEqual(hit.diagnostics.map((d) => d.code).sort(), [
      'outside-snapshot',
      'unknown-symbol',
    ])
    assert.deepEqual(
      hit.origins.map((o) => o.input),
      order,
    )
    for (const origin of hit.origins) {
      assert.deepEqual(
        [origin.status, origin.pages, origin.diagnostics.map((d) => d.code)],
        expected[origin.input.name],
      )
      assert.deepEqual(origin, impact(g, [origin.input]).origins[0])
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
