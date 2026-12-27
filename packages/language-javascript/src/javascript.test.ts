import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import type { LinkedModule, LinkInput, RequestId, SymbolId } from '@depfox/core'
import { javascript, type Tag } from './index.ts'

function extract(source: string) {
  const tags: Tag[] = []
  const summary = javascript.analyzeFile('example.tsx', source, (event) => tags.push(event))
  return { ...summary, tags }
}

await test('Dynamic keys retain call identity through local bindings and optional calls', () => {
  const result = extract(`import {useLedger} from './api'
function open(field: string) {
  const {invoice: {values: price}} = useLedger()
  const alias = price
  function render(price: unknown) { return alias?.[field] }
  return [price[field], price[field], price['fixed'], render({})]
}
const read = (k: string) => useLedger?.().invoice[k]
function direct(k: string) {
  const {invoice: {[k]: value}} = (useLedger as any)()
  return value
}
function local(useLedger: any, k: string) { return useLedger()[k] }
function other(k: string) {
  let data = useLedger()
  data = {}
  return data[k]
}
function load(){ return require?.('./legacy') }`)
  expectValue(
    'impact.dynamic',
    result.references.map((r) => [r.line, r.usage, r.dynamicReads?.map((site) => site.line)]),
    [
      [3, 'call', [5, 6, 6]],
      [8, 'call', [8]],
      [10, 'call', [10]],
      [15, 'call', undefined],
    ],
  )
  assert.deepEqual(
    result.diagnostics.map((d) => [d.line, d.code]),
    [[19, 'unsupported']],
  )
})

await test('Awaited results and assignment patterns preserve only runtime key reads', () => {
  const { references, diagnostics } = extract(`import {load} from './api'
async function fetchOrder(field: string) {
  const {price: invoice} = await load()
  return invoice[field]
}
function unpack(field: string) {
  const result = load()
  let amount
  ;({price: {[field]: amount}} = result)
  return amount
}
function erased(field: string) {
  const local = load()
  interface Header { [local[field]]: string }
  class Local { declare [local[field]]: string }
  return local
}
function real(field: string) {
  const local = load()
  return { [local[field]]: 1 } satisfies Record<string, number>
}`)
  assert.deepEqual(diagnostics, [])
  expectValue(
    'impact.dynamic',
    references.map((r) => [r.line, r.usage, r.dynamicReads?.map((d) => d.line)]),
    [
      [3, 'call', [4]],
      [7, 'call', [9]],
      [13, 'call', undefined],
      [19, 'call', [20]],
    ],
  )
})

await test('Conditional results and destructuring defaults track each possible provider once', () => {
  // 只追溯当前绑定可能收到的值。条件、兄弟属性的默认值都不提供这次读取的对象。
  const choices = extract(`import {load, backup, sibling, enabled} from './api'
function invoice(key: string) {
  const {x = backup(), other = sibling()} = load()
  return x[key]
}
function choose(key: string) {
  const local = load() ?? backup()
  return (enabled() ? local : backup())[key]
}
function same(key: string) {
  const row = load()
  const {nested: {[key]: value} = row} = row
  return [value, row['fixed' as const]]
}`)
  expectValue(
    'impact.dynamic',
    choices.references.map((r) => [r.local, r.dynamicReads?.map((d) => d.line)]),
    [
      ['backup', [4]],
      ['sibling', undefined],
      ['load', [4]],
      ['load', [8]],
      ['backup', [8]],
      ['enabled', undefined],
      ['backup', [8]],
      ['load', [12]],
    ],
  )
})

await test('Independent files use local handles. Writes carry a second range for the binding', () => {
  const source = `const initial = 1
export let current
current = initial
export const next = current + 1`
  const first = extract(source)
  assert.deepEqual(first, extract(source))
  expectValue(
    'adapter.extraction',
    first.symbols.map((s) => [s.name, s.line]),
    [
      ['initial', 1],
      ['current', 2],
      ['next', 4],
    ],
  )
  assert.deepEqual(first.anchors, [
    { file: 'example.tsx', line: 3, end: 3, symbol: first.symbols[1]?.id },
  ])
  expectValue(
    'binding.owners',
    first.references.map((r) => [r.local, r.line, first.symbols[r.owner]?.name]),
    [
      ['initial', 3, 'current'],
      ['current', 4, 'next'],
    ],
  )
  assert.deepEqual(first.diagnostics, [])
})

await test('Interface and alias references remain type evidence with no runtime uses', () => {
  const s = extract(`export const B = 0
export type Shape = typeof B
export interface Props { value: Shape }
export const use=(props:Props)=>props`)
  assert.deepEqual(
    s.symbols.map((d) => [d.name, d.space]),
    [
      ['B', 'value'],
      ['Shape', 'type'],
      ['Props', 'type'],
      ['use', 'value'],
    ],
  )
  expectValue(
    'space.runtime',
    s.references.map((r) => [r.local, r.usage, s.symbols[r.owner]?.name]),
    [
      ['B', 'type', 'Shape'],
      ['Shape', 'type', 'Props'],
      ['Props', 'type', 'use'],
    ],
  )
})

await test('A type-only export remains type-only even when it precedes its import', () => {
  const s = extract("export { Shape as Model }\nimport type {Shape} from './lib'")
  expectValue(
    'space.noRuntime',
    s.exports.map((e) => [e.name, e.space]),
    [['Model', 'type']],
  )
})

await test('JSX events retain import provenance and distinguish spread order', () => {
  const { tags } = extract(`import {Route as R} from 'react-router-dom'
const Page=()=>null
const Route=()=>null
const x=<><R path="/a" {...opts} component={Page}/><R {...opts} path="/b" component={Page}/><Route path="/c"/></>`)
  expectValue(
    'mount.registration',
    tags.map((tag) => [tag.name, tag.origin, tag.imported, tag.specifier]),
    [
      ['R', 'import', 'Route', 'react-router-dom'],
      ['R', 'import', 'Route', 'react-router-dom'],
      ['Route', 'local', undefined, undefined],
    ],
  )
  expectValue(
    'mount.registration',
    tags.map((tag) => [...tag.uncertain]),
    [['path'], [], []],
  )
  assert.equal(tags[1]!.attributes.get('path')?.literal, '/b')
})

await test('A lexical JSX alias carries the real binding and the local tag spelling', () => {
  const s = extract(`import {Button as B} from './lib'
function Page(){const C=B; const D=C; return <D/>}
function Shadow(B: unknown){return <B/>}`)
  const uses = s.references.filter((r) => r.usage === 'jsx')
  expectValue(
    'binding.alias',
    uses.map((r) => [r.local, r.spelling, r.line, r.via]),
    [['B', 'D', 2, s.imports[0]!.id]],
  )
  assert.deepEqual(s.diagnostics, [])
})

await test('An unknown JSX alias and a write with no local owner have locations', () => {
  const s = extract(`function Page(){const C=choose();return <C/>}
external.value=1`)
  expectValue('binding.unknown', s.diagnostics.map((d) => [d.code, d.line]).sort(), [
    ['unknown-jsx', 1],
    ['unknown-write', 2],
  ])
})

await test('A parse failure is not the same as a valid empty module', () => {
  const broken = extract('export const =')
  assert.equal(broken.failed, true)
  expectValue('unknown.locations', broken.diagnostics[0]?.code, 'parse-error')
  expectValue('adapter.extraction', extract('export {}').failed, false)
  assert(!javascript.accepts('file.d.ts'))
  assert(javascript.accepts('file.tsx'))
})

await test('A star barrel without consumers preserves known names without inventing sibling slots', () => {
  const modules = new Map<string, LinkedModule>()
  const input: LinkInput = {
    symbols: [],
    requests: [],
    imports: [],
    exports: [],
    references: [],
    diagnostics: [],
    links: [],
  }
  function register(file: string, locals = new Map<string, SymbolId>()) {
    modules.set(file, { file, failed: false, locals, bindings: new Map(), references: new Map() })
  }
  const barrel = { file: 'index.ts', line: 1, end: 1 }
  register(barrel.file)
  for (const [i, name] of ['A', 'B', 'default'].entries()) {
    const file = name + '.ts'
    const id = i as SymbolId
    const place = { file, line: 1, end: 1 }
    const request = i as RequestId
    register(file, new Map([[name, id]]))
    input.symbols.push({ ...place, id, name, kind: 'VariableDeclarator' })
    input.exports.push({ ...place, name, local: name, space: 'value' })
    input.requests.push({
      ...barrel,
      kind: 'reexport',
      specifier: './' + file,
      target: file,
      status: 'resolved',
    })
    input.exports.push({ ...barrel, name: '*', imported: '*', star: true, request, space: 'value' })
  }
  javascript.link(input, modules)
  assert.deepEqual(input.diagnostics, [])
  expectValue(
    'link.unused',
    input.links.map((link) => [link.file, link.name, link.source]),
    [
      ['A.ts', 'A', 0],
      ['B.ts', 'B', 1],
      ['default.ts', 'default', 2],
      ['index.ts', 'A', 0],
      ['index.ts', 'B', 1],
    ],
  )
})
