import { box, button, el, fold, pages, path, search, factCard } from '../dom.ts'
import { pathExample } from '../impact.ts'
import { impactReference, link } from '../inspector.ts'
import { location } from '../../model.ts'
import type { Card, Scene } from './cards.ts'
import type { Evidence, Row } from './evidence.ts'
import type { Network } from './network.ts'

// 只列当前筛选下确实相邻的声明。直接相邻和画布上的“下一张可见卡片”并不等价。
function neighbors(scene: Scene, node: Card, side: 'inc' | 'out'): Row[] {
  const { net, accepts } = scene.scope
  const members = new Set(node.states)
  const visited = new Set<number>()
  const rows: Row[] = []
  for (const id of members)
    for (const next of net.arcs[side][id]!) {
      if (members.has(next) || visited.has(next)) continue
      const a = net.group(id),
        b = net.group(next)
      if (a !== b && !(side === 'inc' ? accepts(b, a) : accepts(a, b))) continue
      visited.add(next)
      const symbol = net.symbols[next]
      if (symbol) rows.push([symbol.name, location(symbol)])
      if (!symbol) {
        const r = net.routes[next - net.symbols.length]!
        rows.push([r.label, location(r.fact)])
      }
    }
  return rows
}

function row([name, where]: Row) {
  return box('detail-row', el('code', '', name), path(where))
}

function lists(sections: [string, Row[]][]) {
  const host = box('detail-lists')
  const results = box('detail-results')
  function filter(query: string) {
    results.replaceChildren()
    for (const [name, rows] of sections) {
      const found = query ? rows.filter((r) => r.join(' ').toLowerCase().includes(query)) : rows
      if (!found.length) continue
      results.append(
        box('detail-section', el('h3', '', name + ' · ' + found.length), pages(found, row, 12)),
      )
    }
    if (!results.childElementCount) results.append(box('detail-empty', '无匹配项'))
  }
  if (!sections.some(([, list]) => list.length)) return host
  if (sections.some(([, list]) => list.length > 3)) {
    const input = search('搜索符号、别名或位置', filter)
    input.id = 'lookup'
    host.append(input)
  }
  filter('')
  host.append(results)
  return host
}

// 代表路径属于原查询。附加功能条件后，原来的那条代表路径可能恰好绕开所选功能。
function endpoint(net: Network, n: Card, scene: Scene, evidence: Evidence) {
  const host = box('endpoint')
  const mount = n.route === undefined ? undefined : net.routes[n.route]!.fact
  const facts = mount ? [mount] : n.features.map((i) => net.features[i]!.fact)
  for (const fact of facts) host.append(factCard(fact))
  if (!mount || scene.scope.feature >= 0) return host
  const proofs = net.result.paths.filter(
    ({ mount: m }) =>
      m.evidence === mount.evidence &&
      m.symbol === mount.symbol &&
      m.file === mount.file &&
      m.line === mount.line &&
      m.data.path === mount.data.path,
  )
  if (proofs.length)
    host.append(
      fold(
        '起点与代表路径 · ' + proofs.length,
        pages(
          proofs,
          (p) =>
            fold(
              evidence.c.label(p.root) + ' · ' + location(p.path[0]!.symbol),
              pathExample(p, evidence.c),
            ),
          6,
        ),
      ),
    )
  return host
}

function nodeContent(scene: Scene, n: Card, evidence: Evidence, sections: [string, Row[]][]) {
  const net = evidence.net
  const groups: [string, Row[]][] = [
    ['直接上游', neighbors(scene, n, 'inc')],
    ['直接下游', neighbors(scene, n, 'out')],
    ...sections,
  ]
  const body = box('node-evidence', lists(groups), endpoint(net, n, scene, evidence))
  if (n.route !== undefined || n.states.length !== 1) return body
  const k = n.states[0]!
  const symbol = net.symbols[k]!
  const allowed = net.trace.restricted.find(([id]) => id === k)?.[1]
  const exits = (evidence.c.exits.get(symbol.id) ?? []).filter(
    (exit) => !allowed || allowed.some(([file, name]) => file === exit.file && name === exit.name),
  )
  if (exits.length)
    body.append(
      fold(
        '导出与转发 · ' + exits.length,
        pages(exits, (e) => link(evidence.c, e)),
      ),
    )
  return body
}

export class Drawer {
  readonly root = el('aside', 'inspector')
  private readonly closeButton = button('×', () => this.dismiss(), 'dismiss')
  private readonly heading = el('strong', '')
  private readonly content = box('inspector-scroll')
  key = ''
  constructor(
    private evidence: Evidence,
    private dismiss: () => void,
  ) {
    this.root.hidden = true
    this.root.id = 'drawer'
    this.root.setAttribute('aria-label', '详情')
    this.closeButton.setAttribute('aria-label', '关闭详情')
    this.root.append(box('inspector-header', this.heading, this.closeButton), this.content)
  }
  show(key: string, scene: Scene, issues: HTMLElement) {
    const detail = this.evidence.detail(scene, key)
    if (!detail && key !== 'issues') return false
    this.key = key
    this.root.hidden = false
    this.content.scrollTop = 0
    if (!detail) {
      this.heading.textContent = '分析范围与提示'
      this.content.replaceChildren(issues)
      return true
    }
    const node = scene.nodes.get(key)
    const { title, where, hint, sections } = detail
    this.heading.textContent = node ? '节点详情' : '引用详情'
    const intro = box('inspector-intro', el('h2', '', title), path(where))
    if (hint) intro.append(el('p', '', hint))
    this.content.replaceChildren(intro)
    if (node) {
      this.content.append(nodeContent(scene, node, this.evidence, sections))
      return true
    }
    // 浮层按位置归并；详情逐条保留同一行的多次使用及各自的绑定和动态读取。
    const refs = scene.edges.get(key)!.refs
    this.content.append(
      el('h3', '', '引用位置 · ' + refs.length),
      pages(refs, (id) => impactReference(this.evidence.c, id), 10),
    )
    return true
  }
  hide() {
    this.key = ''
    this.root.hidden = true
    this.content.replaceChildren()
  }
}
