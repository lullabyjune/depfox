import {
  parse,
  consume,
  type GraphReader,
  type SymbolId,
  type Consumer,
  type ModuleRequest,
  type Reference,
} from 'depfox'
import { refs, findReferences } from 'depfox/consumers/refs'
import { impact } from 'depfox/consumers/impact'
import { components } from 'depfox/consumers/components'

const renders: Consumer<SymbolId, readonly number[]> = {
  run(graph, id) {
    return findReferences(graph, id, 'jsx').map((row) => row.id)
  },
}

export function check(json: string) {
  const graph = parse(json)
  const selectors = [{ file: 'src/ui/Button.tsx', name: 'Button' }]
  const result = refs(graph, selectors)
  const button = graph.declarations(selectors[0]!.file).find((s) => s.name === 'Button')!
  const ids = consume(
    graph,
    [{ id: 'renders', source: 'local app', create: () => renders }],
    'renders',
    button.id,
  )
  if (ids.length !== 1 || ids[0] !== result.direct[0]?.id)
    throw new Error('Missing direct evidence')
  if (impact(graph, selectors).pages.join() !== '/order') throw new Error('Unexpected impact')
  if (components(graph, '/order').direct[0]?.component?.name !== 'InternalButton')
    throw new Error('Wrong component')
}

function rejectInvalidInput(g: GraphReader, r: Reference, request: ModuleRequest) {
  // @ts-expect-error an occurrence is not a declaration
  g.symbol(r.id)
  // @ts-expect-error dependencies are deeply immutable
  g.snapshot.references.pop()
  // @ts-expect-error a request ID has its own table
  g.request(r.id)
  // @ts-expect-error an export step is not a reference
  g.exportEntry(r.id)
  if (request.status === 'resolved') {
    // @ts-expect-error a resolved request cannot lose its target
    request.target = null
  }
}
