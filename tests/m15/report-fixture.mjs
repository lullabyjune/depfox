import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
export const dist = (name) => import(pathToFileURL(join(dirname(cli), name + '.js')).href)
export const read = (file) => readFileSync(file, 'utf8')
export const json = (file) => JSON.parse(read(file))
export const payload = '</script><img src=https://invalid.example onerror=alert(99)>'
export const entry = 'packages/pricing/tax.ts'
export const page = 'packages/kiosk/view.tsx'
export const route = 'packages/kiosk/routes.tsx'
export const cycle = 'packages/pricing/cycle.ts'

// 人工标注：两个 /checkout 入口分别使用同一个价格动作，第三个同名动作
// 只用于退款。两个 submit 不能因 key、局部名相同就共享影响路径。
const files = {
  'depfox.config.json': '{"features":true,"routes":true}',
  'package.json': '{"name":"shop","workspaces":["packages/*"]}',
  'packages/pricing/package.json': '{"name":"@shop/pricing","exports":"./index.ts"}',
  'packages/kiosk/package.json': '{"name":"@shop/kiosk"}',
  [entry]: 'export const tax = () => 10',
  'packages/pricing/index.ts': "export { tax as compute } from './tax'",
  [cycle]: `export const left = () => right()
export const right = () => left()`,
  [page]: `import { compute as total } from '@shop/pricing'
/** @feat order.submit 提交 订单 */
export const submit = () => total() + total()
export const Cart = () => <b>{submit()}</b>
export const Review = () => <em>{submit()}</em>`,
  [route]: `import { Cart, Review } from './view'
export const routes = <>
  <Route path="/checkout" element={<Cart/>}/>
  <Route path="/checkout" element={<Review/>}/>
</>`,
  'packages/kiosk/refund.tsx': `/** @feat order.submit 退款申请 */
export const submit = () => false
export const routes = <Route path="/refund" element={<button/>}/>`,
  'packages/kiosk/report & price.ts': `import { unsafe } from './${payload}'
export const trouble = unsafe`,
}

// 按真实引用逐条核验，拒绝只验页面总数。两次 total 调用归并为一条传播边。
export const expected = {
  targets: ['order.submit'],
  urls: ['/checkout'],
  actions: [
    [entry, 'tax'],
    [page, 'submit'],
  ],
  cart: [
    [entry, 'tax'],
    [page, 'submit'],
    [page, 'Cart'],
  ],
  review: [
    [entry, 'tax'],
    [page, 'submit'],
    [page, 'Review'],
  ],
  mountLines: [3, 4],
}

export function fixture() {
  const work = mkdtempSync(join(tmpdir(), 'depfox-reports-'))
  const root = join(work, 'project')
  for (const [name, code] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), code)
  }
  return { root, work }
}

export function invoke(root, ...args) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    stdio: 'pipe',
  })
}

export function reports(root, work, ...args) {
  const files = Object.fromEntries(
    ['impact.html', 'graph.html', 'impact.json', 'impact.txt'].map((name) => [
      name,
      join(work, name),
    ]),
  )
  invoke(
    root,
    'consume',
    'impact',
    ...args,
    '--format',
    'html',
    '-o',
    files['impact.html'],
    '--graph-out',
    files['graph.html'],
    '--json-out',
    files['impact.json'],
    '--text-out',
    files['impact.txt'],
  )
  return files
}

export function verifyImpact(result) {
  assert.deepEqual(result.pages, expected.urls)
  assert.deepEqual(result.features, expected.targets)
  assert.equal(result.status, 'incomplete')
  assert.deepEqual(
    result.origins.map((o) => o.status),
    ['matched'],
  )
  assert.equal(result.featurePaths.length, 1)
  assert.deepEqual(
    result.featurePaths.map((p) => p.feature.data.name),
    ['提交 订单'],
  )
  assert.deepEqual(result.paths.map((p) => p.mount.line).sort(), expected.mountLines)
  const chain = (p) => p.path.map(({ symbol }) => [symbol.file, symbol.name])
  assert.deepEqual(chain(result.featurePaths[0]), expected.actions)
  const paths = [...result.paths].sort((a, b) => a.mount.line - b.mount.line)
  assert.deepEqual(paths.map(chain), [expected.cart, expected.review])
  for (const path of paths) {
    assert.equal(path.mount.file, route)
    const [tax, submit, caller] = path.path
    assert.deepEqual(
      [submit.via.source, submit.via.owner, submit.via.line, submit.via.binding.local],
      [tax.symbol.id, submit.symbol.id, 3, 'total'],
    )
    assert.deepEqual(
      [caller.via.source, caller.via.owner, caller.via.line],
      [submit.symbol.id, caller.symbol.id, caller.symbol.line],
    )
  }
  assert(!result.symbols.some((s) => s.file.endsWith('refund.tsx')))
  assert(result.graphDiagnostics.some((d) => d.code === 'unresolved-request' && d.line === 1))
}
