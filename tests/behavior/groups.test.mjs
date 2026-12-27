import { fixture } from './project.mjs'
import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'

// Each form exposes the same UI and a deliberately unrelated sibling.
const producers = {
  function: 'export function Button(){}',
  async: 'export async function Button(){}',
  generator: 'export function* Button(){}',
  class: 'export class Button{}',
  many: 'export const Extra=1, Button=()=>null, Unused=2',
  aliases: 'const Impl=()=>null; export {Impl as Button, Impl as Alternate}',
}
const consumers = {
  neither: ['null', 'null'],
  named: ['<Use/>', 'null'],
  default: ['null', '<Main/>'],
  both: ['<Use/>', '<Main/>'],
}
function check(g, name, present, owner, line) {
  const pick = { file: 'ui.js', name, mode: 'export' }
  const page = '/' + owner.toLowerCase()
  const hit = g.hit(pick)
  assert.deepEqual(hit.pages, present ? [page] : [])
  assert.deepEqual(
    hit.origins.map((o) => [o.input, o.pages]),
    [[pick, present ? [page] : []]],
  )
  assert.equal(hit.status, present ? 'matched' : 'zero')
  assert.deepEqual(hit.diagnostics, [])
  expectValue(
    'binding.exportUse',
    g.direct(pick),
    present ? [['screen.tsx', line, owner, 'jsx']] : [],
  )
  assert.deepEqual(
    hit.paths.map((p) => [p.mount.data.path, p.path.at(-1).symbol.name]),
    present ? [[page, owner]] : [],
  )
}
for (const [kind, decl] of Object.entries(producers))
  for (const [usage, [named, main]] of Object.entries(consumers)) {
    test(
      'M-' +
        kind +
        '-' +
        usage +
        ' · mixed imports preserve each use and exclude lexical shadowing',
      () => {
        const g = fixture({
          'ui.js': decl + '\nexport default function Icon(){}',
          'screen.tsx': [
            "import Main, {Button as Use} from './ui.js'",
            'const Orders=()=>' + named,
            'const Audit=()=>' + main,
            'function Other(Use){ return <Use/> }',
            'const routes=<><Route path="/orders" element={<Orders/>}/><Route path="/audit" element={<Audit/>}/><Route path="/other" element={<Other/>}/></>',
          ].join('\n'),
        }).graph()
        check(g, 'Button', usage === 'both' || usage === 'named', 'Orders', 2)
        check(g, 'default', usage === 'both' || usage === 'default', 'Audit', 3)
        if (kind === 'aliases') check(g, 'Alternate', false, 'Orders', 2)
        if (kind === 'many') check(g, 'Extra', false, 'Orders', 2)
      },
    )
  }
