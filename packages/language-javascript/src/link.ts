import { slot, type ExportId, type Location, type SymbolId } from '@depfox/core'
import type { LinkInput, LinkedModule } from './contract.ts'

// An alias shares its input binding. A default expression captures the value
// in a new binding, even when another branch captures the very same symbol.
type Origin = { source: SymbolId; capture?: ExportId }
type Slot = {
  file: string
  name: string
  steps: Set<ExportId>
  dependents: Set<Slot>
  capture?: ExportId
  origin?: Origin
  ambiguous: boolean
  incomplete: boolean
}

function acceptOrigin(item: Slot, origin: Origin) {
  if (item.ambiguous) return false
  const next =
    item.capture === undefined ? origin : { source: origin.source, capture: item.capture }
  if (!item.origin) {
    item.origin = next
    return true
  }
  if (item.origin.source === next.source && item.origin.capture === next.capture) return false
  item.ambiguous = true
  return true
}

function diagnostic(
  graph: LinkInput,
  { file, line, end }: Location,
  code: string,
  message: string,
) {
  graph.diagnostics.push({ file, line, end, code, message })
}

/**
 * 每个文件的每个公开名称对应一个槽。先沿星号转发收集可见名称，再把显式转发
 * 接到来源槽上。多个出口抵达同一声明可以汇合，不同来源或不同默认捕获会产生歧义。
 * 保留转发步骤，便于离线区分修改某个出口与修改底层实现。
 */
class Exports {
  private readonly slots = new Map<string, Slot>()
  private readonly explicit = new Map<string, ExportId>()
  private readonly uncertainStars = new Map<string, ExportId[]>()

  constructor(
    private readonly graph: LinkInput,
    private readonly modules: ReadonlyMap<string, LinkedModule>,
  ) {
    this.collectNames()
    for (const binding of graph.imports) {
      const target = graph.requests[binding.request]!.target
      if (target && binding.space === 'value' && !binding.namespace)
        this.request(target, binding.imported)
    }
  }

  private uncertain(index: ExportId) {
    const file = this.graph.exports[index]!.file
    const steps = this.uncertainStars.get(file) ?? []
    steps.push(index)
    this.uncertainStars.set(file, steps)
  }

  private collectNames() {
    const parents = new Map<string, ExportId[]>()
    for (const mod of this.modules.values()) {
      if (mod.failed) this.uncertainStars.set(mod.file, [])
    }
    this.graph.exports.forEach((entry, i) => {
      if (entry.space === 'type') return
      const index = i as ExportId
      if (!entry.star) {
        this.explicit.set(slot(entry.file, entry.name), index)
        this.request(entry.file, entry.name)
        return
      }
      const target = this.graph.requests[entry.request!]!.target
      if (!target) return this.uncertain(index)
      const upward = parents.get(target) ?? []
      upward.push(index)
      parents.set(target, upward)
    })
    // Iterate newly discovered parents as well. A failed branch can hide names,
    // but an explicit override at any layer remains authoritative.
    for (const file of this.uncertainStars.keys()) {
      for (const index of parents.get(file) ?? []) this.uncertain(index)
    }
    // Follow each known name upwards. Looking up every name in every sibling
    // would create N² slots for N disjoint files exported by a single barrel.
    for (const child of this.slots.values()) {
      if (child.name === 'default') continue
      for (const index of parents.get(child.file) ?? []) {
        const file = this.graph.exports[index]!.file
        if (this.explicit.has(slot(file, child.name))) continue
        const parent = this.request(file, child.name)
        parent.steps.add(index)
        child.dependents.add(parent)
      }
    }
  }

  private request(file: string, name: string) {
    const id = slot(file, name)
    const prior = this.slots.get(id)
    if (prior) return prior
    const item: Slot = {
      file,
      name,
      steps: new Set(),
      dependents: new Set(),
      ambiguous: false,
      incomplete: this.modules.get(file)!.failed,
    }
    this.slots.set(id, item)
    return item
  }

  private connect(item: Slot) {
    const { file, name } = item
    const index = this.explicit.get(slot(file, name))
    if (index === undefined) {
      if (name === 'default') return
      for (const step of this.uncertainStars.get(file) ?? []) {
        // A known child slot already propagates its own status for this name.
        if (item.steps.has(step)) continue
        item.steps.add(step)
        item.incomplete = true
      }
      return
    }
    item.steps.add(index)
    const mod = this.modules.get(file)!
    const entry = this.graph.exports[index]!
    if (entry.form === 'capture') item.capture = index
    const local = entry.local
    if (local !== undefined && mod.locals.has(local)) {
      acceptOrigin(item, { source: mod.locals.get(local)! })
      return
    }
    const via = local === undefined ? undefined : mod.bindings.get(local)
    const binding = via === undefined ? null : this.graph.imports[via]!
    const request = binding?.request ?? entry.request
    const target = request === undefined ? null : this.graph.requests[request]!.target
    const imported = binding?.imported ?? entry.imported
    if (!target || imported === undefined || binding?.space === 'type' || binding?.namespace) {
      item.incomplete = true
      return
    }
    this.request(target, imported).dependents.add(item)
  }

  // 槽只能新增来源、变为歧义或证据不足。仅在信息变化时重新入队，星号环也会收敛。
  private propagate(queue: Slot[]) {
    for (const item of queue) {
      for (const next of item.dependents) {
        // An ambiguous import cannot be made unique by capturing its value.
        const changed = (item.incomplete && !next.incomplete) || (item.ambiguous && !next.ambiguous)
        next.incomplete ||= item.incomplete
        next.ambiguous ||= item.ambiguous
        const added = item.origin && acceptOrigin(next, item.origin)
        if (changed || added) queue.push(next)
      }
    }
  }

  solve() {
    // Map iteration visits slots discovered by forwarding as well.
    for (const item of this.slots.values()) this.connect(item)
    this.propagate([...this.slots.values()])
    const broken: Slot[] = []
    for (const id of this.explicit.keys()) {
      const item = this.slots.get(id)!
      if (item.origin || item.incomplete || item.ambiguous) continue
      item.incomplete = true
      broken.push(item)
    }
    // A parse failure or broken explicit export cannot prove absence, even
    // if another star candidate provides exactly one known origin.
    this.propagate(broken)
    const results = new Map<string, LinkInput['links'][number]>()
    for (const [id, item] of this.slots) {
      const { file, name } = item
      const origin = item.incomplete || item.ambiguous ? undefined : item.origin
      const source = origin?.source ?? null
      let status: LinkInput['links'][number]['status'] = source === null ? 'unresolved' : 'linked'
      if (item.ambiguous) status = 'ambiguous'
      const steps = [...item.steps].sort((a, b) => a - b)
      const record = { file, name, source, steps, status, ...origin }
      this.graph.links.push(record)
      results.set(id, record)
      const index = this.explicit.get(id)
      if (index !== undefined && source === null)
        diagnostic(this.graph, this.graph.exports[index]!, status + '-export', name || '""')
    }
    return results
  }
}

/** 先求解公共出口，随后一次性回填导入与使用点，查询时无需再次遍历模块。 */
export function link(graph: LinkInput, modules: ReadonlyMap<string, LinkedModule>) {
  const links = new Exports(graph, modules).solve()
  for (const binding of graph.imports) {
    const request = graph.requests[binding.request]!
    if (!request.target || binding.space === 'type') continue
    if (binding.namespace) {
      diagnostic(graph, binding, 'unsupported-namespace', request.specifier)
      continue
    }
    const result = links.get(slot(request.target, binding.imported))!
    binding.source = result.source
    if (binding.source === null)
      diagnostic(
        graph,
        binding,
        result.status + '-import',
        request.specifier + ' → ' + (binding.imported || '""'),
      )
  }
  for (const ref of graph.references) {
    if (ref.via !== null) ref.source = graph.imports[ref.via]!.source
  }
}
