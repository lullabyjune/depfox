import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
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
  assert.deepEqual(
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
  assert.deepEqual(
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
  assert.deepEqual(result.direct, [])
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
  assert(result.diagnostics.some((d) => d.file === 'other.ts' && d.code === 'parse-error'))
  assert.deepEqual(result.direct, [])
  assert.deepEqual(impact(failed, 'lib.ts', 'Button').pages, [])
  const unrelated = project({ ...sources, 'other.ts': 'export const Other = 1' })
  assert.deepEqual(impact(unrelated, 'lib.ts', 'Button').pages, ['/ok'])
  const explicit = project({
    ...sources,
    'index.ts': "export {Button} from './lib'\nexport * from './other'",
  })
  assert.deepEqual(impact(explicit, 'lib.ts', 'Button').pages, ['/ok'])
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
  assert(
    result.diagnostics.some(
      (d) => d.code === 'member-widened' && d.file === 'pages.tsx' && d.line === 2,
    ),
  )
})

await test('R18 · directory and explicit index resolve the same value without merging sites', () => {
  const s = project({
    'lib/index.ts': 'export const Button = () => null',
    'pages.tsx': `import {Button as A} from './lib'
import {Button as B} from './lib/index'
const Page=()=> <><A/><B/></>`,
  })
  const uses = refs(s, 'lib/index.ts', 'Button').direct
  assert.deepEqual(
    uses.map((r) => [r.local, r.line]),
    [
      ['A', 3],
      ['B', 3],
    ],
  )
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
    assert.deepEqual(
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
