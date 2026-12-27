import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build, impact, refs, page, sample, replace, isolated, invoke } from '../helpers.ts'
import expected from '../../samples/react-orders/cases/change-button/expected.json' with { type: 'json' }

const { file, symbol, line } = expected
function rejectCorruptMount(s: string, root: string) {
  const bad = JSON.parse(readFileSync(s, 'utf8')) as {
    facts: { kind: string; evidence?: number }[]
  }
  bad.facts.find((f) => f.kind === 'web.mount')!.evidence = 0
  const corrupted = join(root, 'corrupt.json')
  writeFileSync(corrupted, JSON.stringify(bad))
  assert.throws(() => impact(corrupted, file, symbol), /fact evidence/)
}

await test('R01 · offline orders, two barrels, private render, no sibling or import-only consumer', () => {
  const root = sample('react-orders')
  writeFileSync(join(root, 'depfox.config.ts'), 'throw Error("must not load business config")')
  const { file: s, summary } = build(root)
  assert.deepEqual(summary.diagnostics, [])
  const hit = impact(s, file, symbol)
  const byLine = impact(s, file, line)
  assert.deepEqual(hit.pages, expected.pages)
  assert.deepEqual(byLine.paths, hit.paths)
  assert.deepEqual(
    hit.paths[0]?.path.map((p) => p.symbol.name),
    expected.path,
  )
  assert.deepEqual(
    hit.paths[0]?.path.map((p) => p.via?.line),
    [undefined, 3, 5],
  )
  assert.equal(hit.paths[0]?.mount.line, 4)
  assert.deepEqual(hit.files, ['src/pages.tsx', 'src/routes.tsx', file].sort())
  assert(!hit.symbols.some((s) => s.name === 'AuditPage'))
  const uses = refs(s, file, symbol)
  expectValue(
    'refs.occurrences',
    uses.direct.map((r) => [r.file, r.line, r.local, r.usage, r.ownerName]),
    expected.direct,
  )
  assert.deepEqual(
    uses.indirect.map((s) => s.name),
    ['OrderPage', 'Preview'],
  )
  assert.deepEqual(
    uses.bindings.filter((b) => !b.used).map((b) => b.file),
    expected.unused,
  )
  expectValue(
    'link.forwards',
    uses.forwards.map((f) => f.file).sort(),
    [...expected.forwards].sort(),
  )
  const components = page(s, '/order')
  expectValue(
    'components.target',
    components.direct.map((r) => r.component?.name),
    ['InternalButton'],
  )
  const offline = isolated(s)
  const expand = ['components', '--file', 'src/pages.tsx', '--symbol', 'InternalButton']
  const inner = invoke<typeof components>(...expand, '--snapshot', s)
  assert.deepEqual(
    inner.direct.map((r) => r.component?.name),
    ['Button'],
  )
  assert.deepEqual(offline(...expand), inner)
  rejectCorruptMount(s, root)
  expectValue('offline.replay', offline('impact', '--file', file, '--symbol', symbol), hit)
  expectValue('offline.replay', offline('impact', '--file', file, '--line', String(line)), byLine)
  expectValue('offline.replay', offline('refs', '--file', file, '--symbol', symbol), uses)
  expectValue('offline.replay', offline('components', '--page', '/order'), components)
})

await test('Missing routes preserve references, and parse failures cannot become clean misses', () => {
  const root = sample('react-orders')
  replace(root, 'src/routes.tsx', 'path="/order"', 'path={unknown}')
  const s = build(root).file
  const hit = impact(s, file, symbol)
  assert.equal(hit.status, 'incomplete')
  expectValue('impact.explanation', hit.pages, [])
  assert.equal(hit.direct[0]?.line, 3)
  assert(hit.diagnostics.some((d) => d.code === 'unknown-route' && d.line === 4))
  writeFileSync(join(root, 'src/pages.tsx'), 'export const =')
  const broken = impact(build(root).file, file, symbol)
  assert(broken.diagnostics.some((d) => d.code === 'parse-error' && d.file === 'src/pages.tsx'))
})

await test('R17 · rebuilt and historical snapshots stay independent', () => {
  const root = sample('react-orders')
  const a = build(root).file
  const before = readFileSync(a, 'utf8')
  writeFileSync(
    join(root, 'src/Late.tsx'),
    "import {Button} from './ui/Button'\nexport const Late=()=> <Button/>",
  )
  const b = build(root).file
  assert.equal(refs(b, file, symbol).direct.length, 2)
  assert.equal(refs(a, file, symbol).direct.length, 1)
  expectValue('codec.isolation', readFileSync(a, 'utf8'), before)
  assert.notEqual(refs(a, file, symbol).snapshotId, refs(b, file, symbol).snapshotId)
})
