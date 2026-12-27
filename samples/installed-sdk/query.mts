import {
  parse,
  consume,
  type GraphReader,
  type SymbolId,
  type Consumer,
  type ModuleRequest,
  type Reference,
} from '@nightyang/depfox'
import { refs, findReferences } from '@nightyang/depfox/consumers/refs'
import { impact } from '@nightyang/depfox/consumers/impact'
import { components } from '@nightyang/depfox/consumers/components'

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
  const direct = result.direct
  if (
    ids.length !== 1 ||
    direct.length !== 1 ||
    ids[0] !== direct[0]?.id ||
    direct[0]?.source !== button.id ||
    direct[0]?.file !== 'src/pages.tsx' ||
    direct[0]?.ownerName !== 'InternalButton' ||
    direct[0]?.line !== 3 ||
    direct[0]?.usage !== 'jsx'
  )
    throw new Error('Wrong direct render')
  const hit = impact(graph, selectors)
  if (
    hit.status !== 'matched' ||
    hit.pages.length !== 1 ||
    hit.pages[0] !== '/order' ||
    hit.paths.length !== 1
  )
    throw new Error('Unexpected impact')
  const path = hit.paths[0]!
  if (
    path.root !== button.id ||
    path.mount.line !== 4 ||
    path.path.map((n) => n.symbol.name).join('/') !== 'Button/InternalButton/OrderPage' ||
    path.path[1]?.via?.id !== ids[0] ||
    path.path[2]?.via?.line !== 5
  )
    throw new Error('Incorrect explanation')
  const page = components(graph, '/order')
  if (
    page.direct.length !== 1 ||
    page.direct[0]?.component?.name !== 'InternalButton' ||
    page.direct[0]?.component?.id !== direct[0]?.owner ||
    page.direct[0]?.line !== 5
  )
    throw new Error('Wrong component')
  if (
    components(graph, '/not-mounted').status !== 'unknown-page' ||
    refs(graph, [{ file: 'not-scanned.ts', name: 'Button' }]).status !== 'out-of-scope'
  )
    throw new Error('Missing query boundaries')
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
