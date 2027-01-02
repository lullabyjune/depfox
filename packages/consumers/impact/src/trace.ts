import type { ReferenceId, SymbolId } from '@depfox/core'
import { symbolOf, type KnownMount, type State } from '@depfox/query'
import type { Feature } from './features.ts'

/** 状态序号只在此次查询内有效。两个序号可以引用同一声明，不能合并它们的出边。 */
export type Propagation = {
  symbols: SymbolId[]
  restricted: [number, [string, string][]][]
  roots: number[][]
  edges: [from: number, to: number, ...references: ReferenceId[]][]
  mounts: [number, KnownMount][]
  features: [number, Feature][]
}

/** 查询完成后只传紧凑的状态和证据编号，释放 State 持有的出口及写入限制。 */
export class Trace {
  readonly data: Propagation = {
    symbols: [],
    restricted: [],
    roots: [],
    edges: [],
    mounts: [],
    features: [],
  }
  private ids = new Map<State, number>()
  private number(s: State) {
    const id = this.ids.get(s)
    if (id !== undefined) return id
    const next = this.ids.size
    this.ids.set(s, next)
    this.data.symbols.push(symbolOf(s))
    if (typeof s !== 'number')
      this.data.restricted.push([next, s.links.map((l) => [l.file, l.name])])
    return next
  }
  origin(states: State[]) {
    this.data.roots.push(states.map((s) => this.number(s)))
  }
  matched = (from: State, to: State, refs: ReferenceId[]) => {
    this.data.edges.push([this.number(from), this.number(to), ...refs])
  }
  targets(s: State, mounts: KnownMount[], features: Feature[]) {
    const id = this.number(s)
    for (const mount of mounts) this.data.mounts.push([id, mount])
    for (const feature of features) this.data.features.push([id, feature])
  }
}
