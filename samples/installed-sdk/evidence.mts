import { build, type BuildPlugin } from '@nightyang/depfox/build'
function plugin(useSymbol: boolean): BuildPlugin {
  return {
    id: 'business-pricing',
    setup(on) {
      on.link((api) => {
        const [price, order] = api.declarations('orders.ts')
        if (!price || !order) throw new Error('Missing business symbols')
        const { file, line, end } = order
        api.addEdge(price.id, order.id, useSymbol ? order : { file, line, end })
      })
    },
  }
}
for (const useSymbol of [false, true]) {
  const { snapshot } = build('business', ['.'], null, [plugin(useSymbol)])
  const evidence = snapshot.references.filter((r) => r.usage === 'plugin')
  if (snapshot.edges.length !== 1 || evidence.length !== 1)
    throw new Error('Expected one pricing rule')
  const [ref] = evidence
  if (
    !ref ||
    ref.file !== 'orders.ts' ||
    ref.line !== 2 ||
    ref.end !== 2 ||
    ref.source === null ||
    snapshot.symbols[ref.source]?.name !== 'Price' ||
    snapshot.symbols[ref.owner]?.name !== 'Order'
  )
    throw new Error('Incorrect pricing evidence')
}
