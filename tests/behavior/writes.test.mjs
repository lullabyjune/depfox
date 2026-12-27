import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { fixture, impact } from './project.mjs'

const screens = [
  "import Main,{Button} from './bar.js'",
  'const Home=()=> <Main/>',
  'const Order=()=> <Button/>',
  "const routes=<><Route path='/home' element={<Home/>}/><Route path='/order' element={<Order/>}/></>",
].join('\n')

for (const [form, syntax] of [
  ['live', 'export {Button as default}'],
  ['captured', 'export default Button'],
]) {
  for (const timing of ['before', 'after']) {
    test(
      'W-' + form + '-' + timing + ' · a changed input to a write follows the relevant binding',
      () => {
        const before = timing === 'before'
        const write = 'Button=()=>value'
        const source = [
          "import {value} from './settings.js'",
          'let Button=()=>1',
          ...(before ? [write, syntax] : [syntax, write]),
          'export {Button}',
        ].join('\n')
        const app = fixture({
          'settings.js': 'export const value=2',
          'a.js': source,
          'bar.js': "export {Button, default} from './a.js'",
          'screen.tsx': screens,
        })
        const g = app.snapshot().read()
        const expected = before || form === 'live' ? ['/home', '/order'] : ['/order']
        const inputs = [
          { file: 'settings.js', name: 'value' },
          { file: 'a.js', line: 1, end: 1 },
          { file: 'a.js', line: before ? 3 : 4, end: before ? 3 : 4 },
        ]
        for (const input of inputs) {
          const hit = impact(g, [input])
          expectValue('write.propagation', hit.pages, expected)
          assert.equal(hit.status, 'matched')
          assert.deepEqual(hit.paths.map((p) => p.mount.data.path).sort(), expected)
          for (const p of hit.paths) {
            assert.equal(p.path.at(-1).via.line, p.mount.data.path === '/home' ? 2 : 3)
            if (input.name) assert.equal(p.path[1].via.line, before ? 3 : 4)
          }
        }
        const together = impact(g, [inputs[0], { file: 'a.js', name: 'Button' }, inputs[0]])
        expectValue(
          'write.propagation',
          together.origins.map((o) => o.pages),
          [expected, ['/home', '/order'], expected],
        )
      },
    )
  }
}
