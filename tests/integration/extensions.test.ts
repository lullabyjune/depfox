import assert from 'node:assert/strict'
import { test, expectValue } from '../contracts/scenario.mjs'
import { open, consume } from '../../packages/cli/src/index.ts'
import { build, type BuildPlugin } from '@depfox/engine'
import { impact } from '@depfox/consumer-impact'
import { components } from '@depfox/consumer-components'
import { findReferences } from '@depfox/consumer-refs'

const orders = 'samples/react-orders'
await test('Business producer and consumer exchange a mount contract with no React plugin', () => {
  const custom: BuildPlugin = {
    id: 'company',
    setup(on) {
      let offset: number | undefined
      on.analyze((event) => {
        if (event.attributes.get('path')?.literal === '/order')
          offset = event.attributes.get('element')?.jsx
      })
      on.link((api) => {
        const file = 'src/routes.tsx'
        const ref = api.reference(file, offset!)!
        api.addFact({
          kind: 'web.mount',
          contract: 'web.mount@1',
          file,
          line: ref.line,
          end: ref.end,
          symbol: ref.source!,
          evidence: ref.id,
          data: { path: '/company', component: ref.local },
        })
      })
    },
  }
  const g = open(build(orders, ['.'], null, [custom]).snapshot)
  const file = 'src/ui/Button.tsx'
  expectValue('fact.mount', impact(g, [{ file, name: 'Button' }]).pages, ['/company'])
  assert.equal(components(g, '/company').direct[0]?.component?.name, 'InternalButton')
  const id = g.declarations(file)[0]!.id
  const occurrences = findReferences(g, id, 'jsx')
  assert(occurrences.length)
  for (const ref of occurrences) assert.equal(g.reference(ref.id), ref)
})
await test('A failed async consumer releases resources after its last use', async () => {
  const g = open(build(orders).snapshot)
  const order: string[] = []
  const query = consume(
    g,
    [
      {
        id: 'async',
        source: 'test',
        create: () => ({
          async run() {
            await Promise.resolve()
            order.push('run')
            throw new Error('failed query')
          },
        }),
        dispose: () => order.push('dispose'),
      },
    ],
    'async',
    undefined,
  )
  await assert.rejects(query, /failed query/)
  expectValue('lifecycle.release', order, ['run', 'dispose'])
})
