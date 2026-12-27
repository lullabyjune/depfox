import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '@depfox/core'
import { impact as impactOf } from '@depfox/consumer-impact'
import { build, impact, refs, isolated, page, invoke } from '../helpers.ts'
import pages from '../../samples/consumers-pages/expected.json' with { type: 'json' }
import routes from '../../samples/consumers-routes/expected.json' with { type: 'json' }
import exportsCase from '../../samples/consumers-export/expected.json' with { type: 'json' }

const { file: snapshot } = build('samples/consumers-pages')
const graph = parse(readFileSync(snapshot, 'utf8'))
const byName = (name: string) => ({ file: pages.file, name })

await test('A1 · a mount edit selects this registration, without other aliases or the router', () => {
  const hit = impact(snapshot, pages.file, pages.mountLine)
  expectValue('mount.pages', hit.pages, pages.only)
  assert.deepEqual(
    hit.paths.map((p) => p.mount.line),
    [pages.mountLine],
  )
  assert.deepEqual(impact(snapshot, pages.file, 'Home').pages, pages.home)
  assert.deepEqual(
    isolated(snapshot)('impact', '--file', pages.file, '--line', String(pages.mountLine)),
    hit,
  )
})
await test('A2 · private declaration and public slot have distinct identities', () => {
  const { file: s } = build('samples/consumers-export')
  const name = refs(s, exportsCase.barrel, 'Button')
  assert.equal(name.status, 'incomplete')
  assert(name.diagnostics.some((d) => d.code === 'ambiguous-symbol'))
  assert.deepEqual(impact(s, exportsCase.barrel, 2).pages, exportsCase.mounts)
  assert.deepEqual(impact(s, 'source.tsx', 'Action').pages, exportsCase.source)
  const explicit = ['--snapshot', s, '--file', exportsCase.barrel]
  expectValue(
    'range.export',
    invoke<ReturnType<typeof impact>>('impact', ...explicit, '--export', 'Button').pages,
    exportsCase.mounts,
  )
  assert.equal(
    invoke<ReturnType<typeof refs>>('refs', ...explicit, '--declaration', 'Button').status,
    'zero',
  )
  const uses = invoke<ReturnType<typeof refs>>('refs', ...explicit, '--export', 'Button')
  assert.deepEqual(
    uses.direct.map((r) => r.ownerName),
    ['Public'],
  )
})
await test('A3 · only some changes have known pages, and one symbol is unused', () => {
  const inputs = ['A', 'B', 'Unused'].map(byName)
  const hit = impactOf(graph, inputs)
  expectValue('impact.pages', hit.pages, pages.home)
  expectValue(
    'impact.pages',
    hit.origins.map((o) => [o.input, o.pages]),
    inputs.map((input, i) => [input, i === 0 ? pages.home : []]),
  )
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'scope.states',
    hit.origins.map((o) => o.status),
    pages.joined,
  )
  assert.deepEqual(
    hit.diagnostics.filter((d) => d.code === 'unknown-page').map((d) => d.line),
    [3],
  )
  assert.deepEqual(
    hit.direct.filter((r) => r.local === 'B').map((r) => r.ownerName),
    pages.orphans,
  )
})
await test('A3 · a partly outside selection is incomplete, a fully outside selection is excluded', () => {
  const missing = { file: 'outside.ts', name: 'Shop' }
  const hit = impactOf(graph, [byName('A'), missing])
  assert.deepEqual(hit.pages, pages.home)
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'scope.states',
    hit.origins.map((o) => o.status),
    pages.limited,
  )
  assert.equal(impactOf(graph, [missing]).status, 'out-of-scope')
})

const { file: router } = build('samples/consumers-routes')
await test('A4 · unknown paths do not leak to the outer route, ordinary JSX still propagates', () => {
  const hit = impact(router, 'router.tsx', 'Button')
  expectValue('mount.pages', hit.pages, routes.unknown)
  assert.equal(hit.status, 'incomplete')
  assert.equal(hit.direct[0]?.line, routes.usageLine)
  assert(hit.diagnostics.some((d) => d.code === 'unknown-route' && d.line === 8))
  assert.deepEqual(impact(router, 'router.tsx', 'Both').pages, routes.mixed)
})
await test('A4 · spread order and local names cannot invent confirmed mounts', () => {
  expectValue('mount.pages', impact(router, 'router.tsx', 'Spread').pages, routes.overridden)
  expectValue('mount.pages', impact(router, 'router.tsx', 'Fixed').pages, routes.static)
  expectValue('mount.pages', impact(router, 'local.tsx', 'Label').pages, routes.local)
})
await test('A4 · a proven local const alias preserves its render location', () => {
  const result = page(router, '/alias')
  expectValue(
    'mount.alias',
    result.direct.map((r) => [r.component?.name, r.line]),
    [['Button', 5]],
  )
})
