import type { ReferenceId } from '@depfox/core'
import type { Catalog } from '../catalog.ts'
import type { Card, Link, Scene } from './cards.ts'
import type { Network } from './network.ts'

export type Row = [name: string, location: string]
export type Detail = { title: string; where: string; hint: string; sections: [string, Row[]][] }
function binding(c: Catalog, id: ReferenceId) {
  const r = c.refs.get(id)!
  if (r.via === null) return
  const b = c.imports.get(r.via)!
  const text = b.imported + (b.imported === b.local ? '' : ' → ' + b.local)
  return { b, text: text + ' · ' + c.requests.get(b.request)!.specifier }
}
function append(rows: Map<string, Row[]>, file: string, row: Row) {
  if (!rows.has(file)) rows.set(file, [])
  rows.get(file)!.push(row)
}

// 文件浮层只展示此次查询触达的绑定。限定出口和写入状态不得把同源的所有导出都算进去。
export class Evidence {
  private imports = new Map<string, Row[]>()
  private exports = new Map<string, Row[]>()
  constructor(
    readonly net: Network,
    readonly c: Catalog,
  ) {
    const refs = new Set<ReferenceId>()
    for (const [, , ...ids] of net.trace.edges) for (const id of ids) refs.add(id)
    for (const [, m] of net.trace.mounts) if (m.evidence !== undefined) refs.add(m.evidence)
    const bindings = new Set<number>()
    for (const id of refs) {
      const info = binding(c, id)
      if (!info || bindings.has(info.b.id)) continue
      bindings.add(info.b.id)
      append(this.imports, info.b.file, [info.text, 'L' + info.b.line])
    }
    const restricted = new Map(net.trace.restricted)
    const seen = new Set<string>()
    for (const [k, s] of net.symbols.entries())
      for (const link of c.exits.get(s.id) ?? []) {
        const allowed = restricted.get(k)
        if (allowed && !allowed.some(([file, name]) => file === link.file && name === link.name))
          continue
        const key = JSON.stringify([link.file, link.name])
        if (seen.has(key)) continue
        seen.add(key)
        const entry = c.exports.get(link.steps[0]!)
        const label = link.name + (link.file === s.file ? '' : ' · ' + link.file)
        const row: Row = [label, entry ? 'L' + entry.line : '']
        append(this.exports, s.file, row)
        if (link.file !== s.file) append(this.exports, link.file, [link.name, row[1]])
      }
  }
  card(n: Card): Detail {
    const mount = n.route === undefined ? undefined : this.net.routes[n.route]!
    const states = mount?.states ?? n.states
    if (states.length !== 1) {
      const rows: Row[] = states.map((id) => {
        const s = this.net.symbols[id]!
        return [s.name + ' · ' + s.file, 'L' + s.line]
      })
      return { title: n.name, where: n.sub, hint: '', sections: [['包含的声明', rows]] }
    }
    const sym = this.net.symbols[states[0]!]!
    const file = sym.file
    const hint = mount ? '挂载于 ' + mount.file + ' · L' + mount.line : '本次受影响的文件符号'
    return {
      title: n.name,
      where: file + ' · L' + sym.line,
      hint: sym.name + ' · ' + hint,
      sections: [
        ['导入', this.imports.get(file) ?? []],
        ['导出', this.exports.get(file) ?? []],
      ],
    }
  }
  detail(scene: Scene, key: string) {
    const node = scene.nodes.get(key)
    if (node) return this.card(node)
    const edge = scene.edges.get(key)
    if (edge) return this.edge(scene, edge)
  }
  edge(scene: Scene, e: Link): Detail | undefined {
    if (e.partial || !e.refs.length) return
    const merged = new Map<string, { desc: string; line: number; kind: string; num: number }>()
    const files = new Set<string>()
    for (const id of e.refs) {
      const ref = this.c.refs.get(id)!
      files.add(ref.file)
      const names: Record<string, string> = { member: '成员读取', read: '读取', call: '调用' }
      const kind = names[ref.usage] ?? ref.usage
      const desc = binding(this.c, id)?.text ?? ref.local
      const key = JSON.stringify([ref.file, desc, ref.line, kind, this.net.warnings.has(id)])
      const row = merged.get(key) ?? { desc, line: ref.line, kind, num: 0 }
      row.num++
      merged.set(key, row)
    }
    const rows: Row[] = [...merged.values()].map((x) => [
      x.desc,
      x.kind + (x.num > 1 ? ' × ' + x.num : '') + ' · L' + x.line,
    ])
    const hint = e.warn ? '成员范围无法精确确定，已保留整个声明的影响。' : ''
    const title = scene.nodes.get(e.from)!.name + ' → ' + scene.nodes.get(e.to)!.name
    return { title, where: [...files].join('、'), hint, sections: [['引用', rows]] }
  }
}
