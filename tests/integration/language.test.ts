import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test, expectValue } from '../contracts/scenario.mjs'
import { build, impact, isolated, refs, temporary } from '../helpers.ts'

function project(files: Record<string, string>) {
  const root = temporary()
  for (const [name, source] of Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, source)
  }
  return build(root).file
}

const pages = `const Page = () => <Button/>
const Audit = () => null
const routes = <>
  <Route path="/ok" element={<Page/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>`

await test('A1 · top-level writes keep the changed binding and its value dependencies', () => {
  const s = project({
    'lib.ts': 'const base = 1\nexport let Button\nButton = () => base',
    'pages.tsx': "import {Button} from './lib'\n" + pages,
  })
  const assignment = impact(s, 'lib.ts', 3)
  assert.deepEqual(assignment.pages, ['/ok'])
  assert.deepEqual(assignment.paths, impact(s, 'lib.ts', 'Button').paths)
  const upstream = impact(s, 'lib.ts', 'base')
  assert.deepEqual(upstream.pages, ['/ok'])
  expectValue(
    'write.propagation',
    upstream.paths[0]?.path.map((step) => step.symbol.name),
    ['base', 'Button', 'Page'],
  )
  assert.equal(upstream.paths[0]?.path[1]?.via?.line, 3)
  assert.deepEqual(isolated(s)('impact', '--file', 'lib.ts', '--line', '3'), assignment)
})

await test('A2 · a same-name type import cannot hide the local JSX value', () => {
  const s = project({
    'types.ts': 'export type Button = string',
    'pages.tsx': "import type {Button} from './types'\nconst Button = () => null\n" + pages,
  })
  const uses = refs(s, 'pages.tsx', 'Button')
  expectValue(
    'space.runtime',
    uses.direct.map((r) => [r.line, r.usage, r.ownerName, r.via]),
    [[3, 'jsx', 'Page', null]],
  )
  assert.deepEqual(impact(s, 'pages.tsx', 'Button').pages, ['/ok'])
})

await test('A2 · re-exporting a type-only binding cannot revive a runtime origin', () => {
  const s = project({
    'lib.ts': 'export const Button = () => null',
    'index.ts': "import type {Button} from './lib'\nexport {Button}",
    'pages.tsx': "import {Button} from './index'\n" + pages,
  })
  const result = refs(s, 'lib.ts', 'Button')
  expectValue('space.noRuntime', result.direct, [])
  assert(result.diagnostics.some((d) => d.file === 'pages.tsx' && d.line === 1))
  assert.deepEqual(impact(s, 'lib.ts', 'Button').pages, [])
})

await test('A2 · failed star candidates differ from proven absence and explicit precedence', () => {
  const sources = {
    'lib.ts': 'export const Button = () => null',
    'other.ts': 'export const =',
    'index.ts': "export * from './lib'\nexport * from './other'",
    'pages.tsx': "import {Button} from './index'\n" + pages,
  }
  const failed = project(sources)
  const result = refs(failed, 'lib.ts', 'Button')
  expectValue(
    'diagnostic.sites',
    result.diagnostics.filter((d) => d.code === 'parse-error').map((d) => [d.file, d.line]),
    [['other.ts', 1]],
  )
  assert.deepEqual(result.direct, [])
  expectValue('link.brokenBranch', impact(failed, 'lib.ts', 'Button').pages, [])
  const unrelated = project({ ...sources, 'other.ts': 'export const Other = 1' })
  assert.deepEqual(impact(unrelated, 'lib.ts', 'Button').pages, ['/ok'])
  const explicit = project({
    ...sources,
    'index.ts': "export {Button} from './lib'\nexport * from './other'",
  })
  expectValue('link.brokenBranch', impact(explicit, 'lib.ts', 'Button').pages, ['/ok'])
})

await test('B3 · destructured reads identify the member precision boundary', () => {
  const s = project({
    'model.ts': 'export const model={amount:1,date:2}',
    'pages.tsx': `import {model} from './model'
function Page(){const {amount}=model; return <span>{amount}</span>}
const route=<Route path="/price" element={<Page/>}/>`,
  })
  const result = impact(s, 'model.ts', 'model')
  assert.deepEqual(result.pages, ['/price'])
  expectValue(
    'impact.widened',
    result.diagnostics.filter((d) => d.code === 'member-widened').map((d) => [d.file, d.line]),
    [['pages.tsx', 2]],
  )
  assert(
    result.diagnostics.some(
      (d) => d.code === 'member-widened' && d.file === 'pages.tsx' && d.line === 2,
    ),
  )
})

await test('B7 · a dynamic result read affects its own call and keeps other origins clean', () => {
  const s = project({
    'amount.ts': 'export function calculate(){ return 1 }\nexport const other = () => 2',
    'model.ts': `import {calculate} from './amount'
export const usePrice = () => ({ totals: { net: calculate() } })`,
    'pages.tsx': `import {usePrice} from './model'
import {other} from './amount'
function Price({column}) {
  const {totals} = usePrice()
  const current = totals
  const fixed = usePrice().totals.net
  return <span>{current[column]} {fixed} {other()}</span>
}
function Audit({column}) { const current = {}; return current[column] }
const routes=<><Route path="/bill" element={<Price/>}/><Route path="/audit" element={<Audit/>}/></>`,
  })
  const hit = impact(s, 'amount.ts', 'calculate')
  expectValue(
    'impact.dynamic',
    hit.diagnostics.map((d) => [d.code, d.file, d.line, d.end]),
    [['member-widened', 'pages.tsx', 7, 7]],
  )
  assert.deepEqual(hit.graphDiagnostics, [])
  assert.deepEqual(hit.pages, ['/bill'])
  assert.equal(hit.status, 'incomplete')
  assert.deepEqual(hit.origins[0]!.diagnostics, hit.diagnostics)
  assert.deepEqual(hit.widened, hit.diagnostics)
  const direct = refs(s, 'model.ts', 'usePrice')
  expectValue(
    'impact.dynamic',
    direct.direct.map((r) => [r.usage, r.line]),
    [
      ['call', 4],
      ['call', 6],
    ],
  )
  assert.deepEqual(direct.diagnostics, [])
  const clean = impact(s, 'amount.ts', 'other')
  expectValue(
    'impact.dynamic',
    [clean.pages, clean.status, clean.diagnostics],
    [['/bill'], 'matched', []],
  )
  assert.deepEqual(isolated(s)('impact', '--file', 'amount.ts', '--symbol', 'calculate'), hit)
})

await test('R18 · directory and explicit index resolve the same value without merging sites', () => {
  const s = project({
    'lib/index.ts': 'export const Button = () => null',
    'pages.tsx': `import {Button as A} from './lib'
import {Button as B} from './lib/index'
const Page=()=> <><A/><B/></>`,
  })
  const uses = refs(s, 'lib/index.ts', 'Button').direct
  expectValue(
    'resolve.index',
    uses.map((r) => [r.local, r.line]),
    [
      ['A', 3],
      ['B', 3],
    ],
  )
  assert.notEqual(uses[0]?.source, null)
  assert.equal(uses[0]?.source, uses[1]?.source)
  assert.notEqual(uses[0]?.id, uses[1]?.id)
})

await test('B2 · type aliases and interfaces have source identities without value propagation', () => {
  const s = project({
    'types.ts': `export const B=1
export type Shape = typeof B
export interface Props {
  value: Shape
}
export const use = (props: Props) => props`,
  })
  for (const [name, line] of [
    ['Shape', 2],
    ['Props', 4],
  ] as const) {
    const byName = impact(s, 'types.ts', name)
    const byLine = impact(s, 'types.ts', line)
    expectValue(
      'space.runtime',
      byName.symbols.map((symbol) => symbol.name),
      [name],
    )
    assert.deepEqual(byLine.symbols, byName.symbols)
  }
  assert.deepEqual(refs(s, 'types.ts', 'B').direct, [])
  assert.deepEqual(
    impact(s, 'types.ts', 'B').symbols.map((s) => s.name),
    ['B'],
  )
})
