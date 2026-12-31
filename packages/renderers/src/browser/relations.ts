import type { ReadEdge, SymbolId } from '@depfox/core'
import { location, type Trail } from '../model.ts'
import type { Catalog, PickSymbol } from './catalog.ts'
import { box, button, chip, el, fold, note, pages, path } from './dom.ts'

type Level = { id: SymbolId; edge: ReadEdge; distance: number; repeated: boolean }

// 这里只显示选中节点周围的静态边，不尝试解释哪些规则适用于某次改动。
// 每个节点在一个方向至多展开一次，仍保留指向已发现节点的边（环或汇合）。
function neighbours(c: Catalog, start: SymbolId, depth: number, down: boolean) {
  const map = down ? c.outgoing : c.incoming
  const queue = [{ id: start, depth: 0 }]
  const seen = new Set([start])
  const rows: Level[] = []
  for (const current of queue) {
    if (current.depth >= depth) continue
    const distance = current.depth + 1
    for (const edge of map.get(current.id) ?? []) {
      const id = down ? edge.to : edge.from
      const repeated = seen.has(id)
      rows.push({ id, edge, distance, repeated })
      if (repeated) continue
      seen.add(id)
      queue.push({ id, depth: distance })
    }
  }
  return rows
}

function edgeCard(c: Catalog, row: Level, pick: PickSymbol, selected: Set<number>) {
  const { edge, id, distance, repeated } = row
  const node = c.symbols.get(id)!
  const highlights = edge.rules.filter((rule) => selected.has(rule.evidence))
  const representative = edge.rules.some((rule) => c.representative.has(rule.evidence))
  const card = box(
    'neighbor',
    chip('第 ' + distance + ' 层'),
    button(node.name, () => pick(id), 'link'),
    path(location(node)),
  )
  const from = c.label(edge.from)
  const to = c.label(edge.to)
  if (distance === 1) card.classList.add('direct')
  card.append(note(from + ' → ' + to))
  if (repeated) card.append(chip('已发现 · 环或汇合'))
  if (highlights.length) card.append(chip('当前路径', 'matched'))
  if (!highlights.length && representative) card.append(chip('代表路径', 'matched'))
  const records = pages(
    edge.rules,
    (rule) => {
      const ref = c.refs.get(rule.evidence)!
      const label = '#' + ref.id + ' · ' + ref.usage + ' · ' + location(ref)
      return button(label, () => pick(id, ref.id), 'link')
    },
    5,
  )
  card.append(fold('引用证据 · ' + edge.rules.length, records, highlights.length > 0))
  return card
}

// 只画确实连接焦点的一级边。后续层按各自端点标注，不能把一列里的
// 孙节点都连到中心。分页或展开证据后重新按可见卡片定位。
function diagram(left: HTMLElement, center: HTMLElement, right: HTMLElement) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('aria-hidden', 'true')
  const root = box('canvas', svg, left, center, right)
  function draw() {
    svg.replaceChildren()
    const start = svg.getBoundingClientRect()
    if (!start.width) return
    const focus = center.getBoundingClientRect()
    for (const item of root.querySelectorAll('.neighbor.direct')) {
      const card = item.getBoundingClientRect()
      const incoming = left.contains(item)
      const a = incoming ? card : focus
      const b = incoming ? focus : card
      const x = a.right - start.left
      const y = a.top + a.height / 2 - start.top
      const end = b.left - start.left
      const tip = b.top + b.height / 2 - start.top
      const mid = (x + end) / 2
      const edge = document.createElementNS(ns, 'path')
      edge.setAttribute(
        'd',
        `M${x} ${y} C${mid} ${y} ${mid} ${tip} ${end - 1} ${tip} m-5 -4 l5 4 -5 4`,
      )
      if (item.querySelector('.matched')) edge.classList.add('active')
      svg.append(edge)
    }
  }
  const observer = new ResizeObserver(draw)
  for (const child of [left, right, center, root]) observer.observe(child)
  root.addEventListener('click', () => requestAnimationFrame(draw))
  return root
}

export function surroundings(c: Catalog, id: SymbolId, pick: PickSymbol, trail?: Trail) {
  const canvas = box('relations')
  const selected = new Set(trail?.path.flatMap((s) => (s.via ? [s.via.id] : [])))
  let depth = c.graph.focus.depth
  function draw() {
    const up = neighbours(c, id, depth, false)
    const down = neighbours(c, id, depth, true)
    const list = (rows: Level[]) => pages(rows, (row) => edgeCard(c, row, pick, selected), 6)
    const collapse = button(
      '收起一层',
      () => {
        depth--
        draw()
      },
      'subtle',
    )
    const expand = button(
      '展开一层',
      () => {
        depth++
        draw()
      },
      'subtle',
    )
    expand.disabled = ![up, down].some((rows) =>
      rows.some((e) => !e.repeated && e.distance === depth),
    )
    collapse.disabled = depth <= 1
    const center = box('center', el('strong', '', c.label(id)), note('当前声明'))
    const left = box('upstream', el('h3', '', '上游依赖 → ' + up.length), list(up))
    const right = box('downstream', el('h3', '', '→ 下游使用者 ' + down.length), list(down))
    const toolbar = box('toolbar', chip('深度 ' + depth), collapse, expand)
    canvas.replaceChildren(
      toolbar,
      note('箭头从依赖指向使用者。显示静态边，展开不改变影响结果。'),
      diagram(left, center, right),
    )
  }
  draw()
  return canvas
}
