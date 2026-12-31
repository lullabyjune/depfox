import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

// A release run exercises the actual portable JS and declaration contract. Tests
// name declarations and line numbers from the handwritten files, never graph IDs.
const dist = process.env.DEPFOX_CLI && dirname(process.env.DEPFOX_CLI)
const load = (file, pkg) => import(dist ? pathToFileURL(join(dist, file + '.js')).href : pkg)
const { parse } = await load('index', '@depfox/core')
const { build, reactRoutes } = await load('build', '@depfox/engine')
const { features } = await load('build', '@depfox/plugin-feature')
const { impact } = await load('consumers/impact', '@depfox/consumer-impact')

function snapshot(files, plugins = [features()]) {
  const dir = mkdtempSync(join(tmpdir(), 'depfox-features-'))
  for (const [name, code] of Object.entries(files)) writeFileSync(join(dir, name), code)
  return parse(JSON.stringify(build(dir, ['.'], null, plugins).snapshot))
}

const orders = `export const calculate = () => 100
/** @feat order.submit 提交订单 */
export function submit() { return calculate() }
/** @feat order.preview 预览订单 */
export const preview = () => calculate()
/** @feat order.cancel 取消订单 */
export const cancel = () => 0`
const file = 'order.ts'
const byName = (name) => ({ file, name, mode: 'declaration' })
const select = byName('calculate')

const annotationSites = {
  [file]: `const str = "/** @feat string 不是注释 */"
/* @feat plain 不是 JSDoc */
const plain = 1
/** description with @feat text 非标签 */
const prose = 2
/**
 * @feat order.submit 提交 订单
 * @feat order.submit 提交 订单
 * @feat order.bulk 批量提交
 */
export default function submit() { return plain }
/** @feat missingName */
export const invalid = true
/** @feat .bad 非法 */
const bad = false
/** @feat both 不能确定 */
const a = 1, b = 2
/** @feat orphan 无声明 */
console.log(str)
/** @feat kind 纯类型 */
type OnlyType = string
function outer() {
  /** @feat local 局部声明 */
  const inner = 1
  return inner
}`,
}

test('F01 · JSDoc binds exactly one runtime declaration, preserving every annotation site', () => {
  const graph = snapshot(annotationSites)
  const facts = graph.factsByKind('feature')
  assert.deepEqual(
    facts.map((f) => [
      graph.symbol(f.symbol).name,
      f.data.key,
      f.data.name,
      f.line,
      f.end,
      f.data.locations,
    ]),
    [
      [
        'submit',
        'order.submit',
        '提交 订单',
        7,
        7,
        [
          { line: 7, end: 7 },
          { line: 8, end: 8 },
        ],
      ],
      ['submit', 'order.bulk', '批量提交', 9, 9, [{ line: 9, end: 9 }]],
    ],
  )
  assert(facts.every((f) => f.contract === 'feature@1' && f.producer === 'feature@1'))
  assert.deepEqual(
    graph.diagnostics.map((d) => [d.line, d.code]),
    [
      [12, 'invalid-feature'],
      [14, 'invalid-feature'],
      [16, 'unbound-feature'],
      [18, 'unbound-feature'],
      [20, 'unbound-feature'],
      [23, 'unbound-feature'],
    ],
  )
})

// The two paths are known from the two direct calls. A sibling sharing a
// source file does not call calculate and cannot appear in this answer.
function assertCalculation(hit) {
  assert.deepEqual(hit.features, ['order.preview', 'order.submit'])
  assert.deepEqual(hit.origins[0].features, hit.features)
  assert.deepEqual(
    hit.origins[0].featurePathIds
      .map((id) => {
        const { root, feature, path } = hit.featurePaths[id]
        assert.equal(root, path[0].symbol.id)
        assert.equal(path[0].via, null)
        assert.equal(path.length, 2)
        assert.equal(path[1].symbol.id, feature.symbol)
        assert.equal(path[1].via.owner, feature.symbol)
        assert.equal(path[1].via.source, root)
        return [
          feature.data.key,
          feature.data.name,
          feature.line,
          path[0].symbol.name,
          path[1].symbol.name,
          path[1].via.line,
          path[1].via.usage,
        ]
      })
      .sort(),
    [
      ['order.preview', '预览订单', 4, 'calculate', 'preview', 5, 'call'],
      ['order.submit', '提交订单', 2, 'calculate', 'submit', 3, 'call'],
    ],
  )
}

test('F02 · feature names and reference sites survive offline replay and catch a rewired call', () => {
  const query = (code) => impact(snapshot({ [file]: code }), [select])
  assertCalculation(query(orders))
  // Equal counts, wrong ownership. A test looking only at the total would pass.
  const moved = query(
    orders.replace('return calculate()', 'return 0').replace('() => 0', '() => calculate()'),
  )
  assert.deepEqual(moved.features, ['order.cancel', 'order.preview'])
  assert.throws(() => assertCalculation(moved), assert.AssertionError)
})

test('F03 · cycle and diamond preserve attribution, duplicates and distinct same-key declarations', () => {
  const graph = snapshot({
    [file]: `export const left = 1, right = 2
const branchA = () => left + branchB()
const branchB = () => left + branchA()
/** @feat order.submit 提交 */
const submit = () => branchA() + branchB()
/** @feat order.submit 代提交 */
const delegated = () => right
/** @feat order.batch 批量 */
const batch = () => submit() + delegated()`,
  })
  const hit = impact(graph, ['right', 'left', 'left'].map(byName))
  const legs = hit.origins.map((o) =>
    o.featurePathIds
      .map((i) => {
        const p = hit.featurePaths[i]
        return p.path.map((k) => k.symbol.name).join('/')
      })
      .sort(),
  )
  const left = legs[1]
  assert.deepEqual(
    legs.map((leg) => leg.length),
    [2, 2, 2],
    'feature.paths',
  )
  assert.deepEqual(legs[0], ['right/delegated', 'right/delegated/batch'])
  assert.equal(left.length, 2)
  assert.match(left[0], /^left\/branch[AB]\/submit$/)
  assert.equal(left[1], left[0] + '/batch')
  assert.deepEqual(legs[2], left)
  assert.deepEqual(hit.features, ['order.batch', 'order.submit'])
  assert.equal(hit.featurePaths.length, 4)
})

test('F03 · an export change crosses only consumers of that barrel, unlike the shared implementation', () => {
  const graph = snapshot({
    [file]: orders,
    'api.ts': "export {submit as place} from './order'",
    'client.ts': `import {place} from './api'
import {submit} from './order'
/** @feat order.client 提交 */
const client = () => place()
/** @feat order.direct 直接调用 */
const direct = () => submit()`,
  })
  const hit = impact(graph, [{ file: 'api.ts', name: 'place', mode: 'export' }, byName('submit')])
  assert.deepEqual(
    hit.origins.map((o) => o.features),
    [['order.client'], ['order.client', 'order.direct', 'order.submit']],
  )
  const proof = hit.featurePaths[hit.origins[0].featurePathIds[0]]
  assert.equal(proof.path[1].via.binding.local, 'place')
  assert.equal(proof.path[1].via.line, 4)
})

test('F04 · applicability of React endpoints is independent of feature evidence', () => {
  const source = { [file]: orders }
  const pure = impact(snapshot(source), [select])
  assert.deepEqual(
    [pure.status, pure.targets, pure.diagnostics],
    ['matched', { features: true, pages: false }, []],
  )
  const web = impact(snapshot(source, [features(), reactRoutes()]), [select])
  assert.deepEqual(
    [web.status, web.targets, web.origins[0].diagnostics.map((d) => d.code)],
    ['incomplete', { features: true, pages: true }, ['unknown-page']],
  )
  assertCalculation(web)
})

test('F05 · a page does not spread impact to unrelated actions or collapse mounts sharing a URL', () => {
  const graph = snapshot(
    {
      [file]: orders,
      'routes.tsx': `import {submit,cancel} from './order'
const Page=()=> <><button onClick={submit}/><button onClick={cancel}/></>
export const routes=<>
  <Route path="/order" element={<Page/>}/>
  <Route path="/order" element={<Page/>}/>
</>`,
    },
    [features(), reactRoutes()],
  )
  const result = impact(graph, [byName('submit'), byName('cancel')])
  assert.deepEqual(result.pages, ['/order'])
  assert.deepEqual(
    result.origins.map((o) => o.features),
    [['order.submit'], ['order.cancel']],
  )
  assert.deepEqual(
    result.origins.map((o) => o.pathIds.map((id) => result.paths[id].mount.line)),
    [
      [4, 5],
      [4, 5],
    ],
  )
})

test('F06 · unlabelled, excluded and unparseable code retain distinct evidence', () => {
  const graph = snapshot({
    [file]: orders + '\nexport const raw=()=>1\nexport const caller=()=>raw()',
    'broken.ts': 'export const bad=;',
  })
  const hit = impact(graph, [byName('raw'), { file: 'absent.ts', mode: 'file' }])
  assert.equal(hit.status, 'incomplete')
  assert.deepEqual(
    hit.origins.map((o) => o.status),
    ['zero', 'out-of-scope'],
  )
  // The symbol collection is unordered. The observed read, not iteration order,
  // distinguishes the caller from the declaration.
  assert.deepEqual(hit.symbols.map((s) => s.name).sort(), ['caller', 'raw'])
  assert.deepEqual(
    hit.direct.map((r) => [r.local, r.ownerName, r.line]),
    [['raw', 'caller', 9]],
  )
  assert.deepEqual(hit.features, [])
  assert.deepEqual(
    hit.graphDiagnostics.map((d) => [d.file, d.code]),
    [['broken.ts', 'parse-error']],
  )
})

test('F07 · toggling the plugin adds facts without changing language bindings or rules', () => {
  const source = { [file]: orders }
  const enabled = snapshot(source)
  const disabled = snapshot(source, [])
  for (const k of ['symbols', 'references', 'edges', 'exports', 'links'])
    assert.deepEqual(enabled.snapshot[k], disabled.snapshot[k])
  assert.deepEqual(disabled.factsByKind('feature'), [])
  const hit = impact(enabled, [{ file, mode: 'file' }])
  assert.deepEqual(hit.features, ['order.cancel', 'order.preview', 'order.submit'])
  assert.deepEqual(hit.origins[0].diagnostics, [])
})
