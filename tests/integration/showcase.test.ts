import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyzeCommerce, button, location } from '../../scripts/demo/commerce.ts'
import { render } from '../../scripts/demo/render.ts'
import { build, cli, impact, replace, sample } from '../helpers.ts'

await test('Fox Market · one offline snapshot distinguishes rates, exports and JSX aliases', () => {
  const demo = analyzeCommerce(cli)
  const { discount, shipping, implementation, publicEntry, uses, checkout } = demo
  for (const result of [shipping, implementation, publicEntry, uses, checkout]) {
    assert.equal(result.snapshotId, discount.snapshotId)
  }
  expectValue('offline.showcase', discount.pages, ['/cart', '/checkout', '/orders', '/promotion'])
  assert.deepEqual(shipping.pages, ['/shipping'])
  const order = discount.paths.find((p) => p.mount.data.path === '/orders')
  assert.deepEqual(
    order?.path.map((s) => s.symbol.name),
    ['discountedTotal', 'PriceDetail', 'OrdersPage'],
  )
  assert.equal(order?.path[1]?.via?.line, 5)
  assert.deepEqual(implementation.pages, ['/checkout', '/refund'])
  expectValue('range.export', publicEntry.pages, ['/checkout'])
  assert.deepEqual(
    uses.direct.map((r) => [location(r), r.local, r.usage]),
    [
      ['apps/admin/app.tsx:7', 'PaymentButton', 'jsx'],
      ['apps/storefront/app.tsx:13', 'Submit', 'jsx'],
    ],
  )
  assert.deepEqual(
    uses.forwards.map((r) => r.name),
    ['PayNow'],
  )
  assert.deepEqual(uses.bindings.filter((b) => !b.used).map(location), ['apps/merchant/app.tsx:3'])
  expectValue(
    'components.target',
    checkout.direct.map((r) => [r.local, r.component?.name, r.line]),
    [
      ['OrderTotal', 'OrderTotal', 12],
      ['Submit', 'PaymentButton', 13],
    ],
  )
  assert.equal(
    readFileSync('docs/commerce.svg', 'utf8'),
    render(demo),
    'Refresh with pnpm demo:render',
  )
})

await test('Fox Market · a missing payment entry leaves the refund path incomplete', () => {
  const root = sample('showcase/commerce')
  replace(root, 'packages/payments/package.json', './index.ts', './missing.ts')
  const hit = impact(build(root).file, button, 'PaymentButton')
  assert.equal(hit.status, 'incomplete')
  expectValue('resolve.package', hit.pages, ['/refund'])
  expectValue(
    'diagnostic.sites',
    hit.diagnostics.map((d) => [d.code, d.message, location(d)]),
    [
      ['unresolved-request', '@market/payments', 'apps/merchant/app.tsx:3'],
      ['unresolved-request', '@market/payments', 'apps/storefront/app.tsx:3'],
    ],
  )
})
