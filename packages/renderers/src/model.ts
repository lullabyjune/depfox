import type { Changes, Location, Selector } from '@depfox/core'
import type { GraphProjection } from '@depfox/consumer-graph'
import type { impact, Propagation } from '@depfox/consumer-impact'

type Query = { query?: { id: string; consumer: string } | undefined }

export type ImpactResult = ReturnType<typeof impact> &
  Query & { changes?: Changes | undefined; propagation?: Propagation }
export type Projection = GraphProjection & Query
export type Report = {
  mode: 'impact' | 'graph'
  graph: Projection
  impact?: ImpactResult
  propagation?: Propagation
  local?: { symbols: number; edges: number; files: number }
}
export type Origin = ImpactResult['origins'][number]
export type RoutePath = ImpactResult['paths'][number]
export type FeaturePath = ImpactResult['featurePaths'][number]
export type Trail = RoutePath | FeaturePath

export function location({ file, line, end }: Location) {
  return file + ':' + line + (end > line ? '-' + end : '')
}

export function selector(input: Selector) {
  if ('line' in input) return location(input)
  if ('name' in input) return input.file + ' · ' + (input.mode ? input.mode + ' ' : '') + input.name
  return input.file
}

export function versions(r: ImpactResult | Projection) {
  const source = r.source
  const versions = [
    ['Source', source.kind],
    ['Snapshot', r.snapshotId],
    ['Scope', r.scope.roots.join(', ')],
  ]
  if (source.head) versions.push(['HEAD', source.head])
  versions.push(['Content', source.contentId])
  versions.push(
    ['Analyzer', r.analysis.analyzer],
    ['Language', r.analysis.language],
    ['Plugins', r.analysis.plugins.join(', ')],
  )
  if (source.prefix) versions.push(['Root', source.prefix])
  if (r.query) versions.push(['Query', r.query.id])
  if ('changes' in r && r.changes) {
    versions.push(['Base', r.changes.base], ['Merge base', r.changes.mergeBase])
  }
  return versions.map(([name, value]) => ({ name: name!, value: value! }))
}

// A deletion or a tag-only change can have no current-side selector.
// Include paths cited by the provider as well as those present in the query.
export function inputFiles(r: ImpactResult) {
  const sources = new Set(r.origins.map((o) => o.input.file))
  for (const group of [r.changes?.history, r.changes?.diagnostics, r.changes?.metadata])
    for (const entry of group ?? []) sources.add(entry.file)
  return [...sources]
}

export function factOf(item: Trail) {
  return 'feature' in item ? item.feature : item.mount
}

export function targetOf(item: Trail) {
  if ('feature' in item)
    return String(item.feature.data.key) + ' · ' + String(item.feature.data.name)
  return item.mount.data.path
}
