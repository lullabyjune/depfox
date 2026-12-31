import type { SymbolId } from '@depfox/core'
import type { ImpactResult, Projection } from './model.ts'

// 仅保留已分析到的声明、一跳相邻声明和对应引用。邻居在完整图中
// 还可能有其他关系。总数另存，界面说明局部视图的边界，不宣称依赖到此为止。
export function localEvidence(impact: ImpactResult, g: Projection): Projection {
  const affected = new Set(impact.symbols.map((s) => s.id))
  const shown = new Set<SymbolId>(affected)
  const edges = g.edges.filter(({ from, to }) => {
    if (!affected.has(from) && !affected.has(to)) return false
    shown.add(from)
    shown.add(to)
    return true
  })
  const references = g.references.filter(
    (r) => affected.has(r.owner) || (r.source !== null && affected.has(r.source)),
  )
  const symbols = g.symbols.filter((s) => shown.has(s.id))
  const paths = new Set([...symbols.map((s) => s.file), ...impact.files])
  const links = g.links.filter((l) => l.source !== null && shown.has(l.source))
  // 声明的公共出口可能位于没有本地 Symbol 的 barrel 中。
  for (const link of links) {
    paths.add(link.file)
    for (const step of link.steps) paths.add(g.exports[step]!.file)
  }
  const facts = g.facts.filter((f) => shown.has(f.symbol))
  for (const fact of facts) paths.add(fact.file)
  for (const ref of references) paths.add(ref.file)
  const files = g.files.filter((row) => paths.has(row.file))
  const roots = new Set(files.map((f) => f.packageRoot))
  return {
    ...g,
    files,
    symbols,
    edges,
    references,
    facts,
    links,
    packages: g.packages.filter((p) => roots.has(p.root)),
    fileEdges: g.fileEdges.filter((pair) => paths.has(pair.from) && paths.has(pair.to)),
    packageEdges: g.packageEdges.filter((pair) => roots.has(pair.from) && roots.has(pair.to)),
    imports: g.imports.filter((b) => paths.has(b.file)),
    exports: g.exports.filter((e) => paths.has(e.file)),
    requests: g.requests.filter((r) => paths.has(r.file)),
    anchors: g.anchors.filter((a) => shown.has(a.symbol)),
  }
}
