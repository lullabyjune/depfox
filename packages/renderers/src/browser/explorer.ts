import type { ReferenceId, SymbolId } from '@depfox/core'
import { location, type ImpactResult, type Projection, type Trail } from '../model.ts'
import { Catalog } from './catalog.ts'
import {
  box,
  button,
  card,
  chip,
  factName,
  fold,
  note,
  pages,
  path,
  search,
  summary,
  title,
  warning,
} from './dom.ts'
import { fileRecords, inspectReference, symbolRecords } from './inspector.ts'
import { surroundings } from './relations.ts'

type Row = { label: string; hint: string; show: () => void; id?: SymbolId; mark?: string }
type Tab = '包' | '文件' | '符号' | '业务事实' | '诊断'
const loose = '无包归属'

function groups<K extends string | null>(
  edges: { from: K; to: K; count: number }[],
  id: K,
  show: (name: K) => void,
) {
  const pairs = edges.filter((e) => e.from === id || e.to === id)
  return fold(
    '归并边 · ' + pairs.length + ' 组',
    pages(pairs, (e) => {
      const caption = (e.from ?? loose) + ' → ' + (e.to ?? loose) + ' · ' + e.count + ' 条'
      return button(caption, () => show(e.from === id ? e.to : e.from), 'link')
    }),
    true,
  )
}

export class Explorer {
  readonly root = box('explorer')
  private readonly panel = box('panel')
  private readonly list = box('list')
  private readonly tabs = box('tabs')
  private readonly field = search('搜索包、文件、声明、功能与页面', (value) => {
    this.query = value
    this.show()
  })
  private query = ''
  private tab: Tab = '包'
  private readonly graph: Projection
  private readonly impact?: ImpactResult | undefined
  private index?: Catalog
  get catalog() {
    return (this.index ??= new Catalog(this.graph, this.impact))
  }
  private rows: Row[] = []
  private readonly pick = (id: SymbolId, ref?: ReferenceId, trail?: Trail) =>
    this.inspect(id, ref, trail)

  constructor(g: Projection, impact?: ImpactResult) {
    this.graph = g
    this.impact = impact
  }
  mount() {
    const g = this.graph
    const metrics = summary([
      ['包', g.packages.length],
      ['文件', g.files.length],
      ['声明', g.symbols.length],
      ['传播边', g.edges.length],
      ['引用', g.references.length],
    ])
    for (const key of ['包', '文件', '符号', '业务事实', '诊断'] as const) {
      const b = button(key, () => this.select(key), 'choice')
      this.tabs.append(b)
    }
    const left = box('pane', this.tabs, this.field, this.list)
    this.root.append(metrics, box('split', left, this.panel))
    const id = g.focus.ids[0]
    if (id !== undefined && g.focus.name) this.inspect(id)
    if (!g.focus.name || id === undefined) {
      const tab = g.packages.length ? '包' : '文件'
      this.select(g.focus.file ? '文件' : tab, g.focus.file)
    }
    return this.root
  }

  private select(tab: Tab, query = '') {
    this.tab = tab
    this.query = query.toLowerCase()
    this.field.value = query
    this.rows = this.entries()
    for (const button of this.tabs.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.textContent === tab))
    this.show()
  }

  private entries(): Row[] {
    const g = this.graph
    if (this.tab === '包')
      return [...g.packages]
        .sort((a, b) => b.symbols - a.symbols)
        .map((p) => ({
          label: p.name ?? p.root,
          hint: p.root + ' · ' + p.files + ' 文件 · ' + p.symbols + ' 声明',
          show: () => this.pkg(p.root),
        }))
    if (this.tab === '文件')
      return g.files.map((f) => ({
        label: f.file,
        hint: (f.packageRoot ?? loose) + ' · ' + f.symbols + ' 声明',
        show: () => this.file(f.file),
      }))
    if (this.tab === '业务事实')
      return g.facts.map((f) => ({
        label: factName(f),
        hint: location(f) + ' · ' + this.catalog.label(f.symbol),
        show: () => this.symbol(f.symbol),
      }))
    if (this.tab === '诊断')
      return g.diagnostics.map((d) => ({
        label: d.code,
        hint: location(d),
        show: () => this.panel.replaceChildren(warning(d), fileRecords(this.catalog, d.file)),
      }))
    return g.symbols.map((s) => ({
      id: s.id,
      label: s.name,
      hint: location(s) + ' · #' + s.id,
      mark: this.catalog.mark(s.id),
      show: () => this.symbol(s.id),
    }))
  }

  private show(id?: SymbolId) {
    const rows = this.query
      ? this.rows.filter((r) => (r.label + ' ' + r.hint).toLowerCase().includes(this.query))
      : this.rows
    const active = id === undefined ? 0 : rows.findIndex((row) => row.id === id)
    const listing = pages(
      rows,
      (row, i) => {
        const item = card(
          row.label,
          row.hint,
          () => {
            for (const b of this.list.querySelectorAll('.card'))
              b.setAttribute('aria-pressed', 'false')
            item.setAttribute('aria-pressed', 'true')
            row.show()
          },
          i === active,
        )
        if (row.mark) item.append(chip(row.mark, 'matched'))
        return item
      },
      25,
      Math.max(active, 0),
    )
    this.list.replaceChildren(note(rows.length + ' 条记录'), listing)
    if (id !== undefined) return
    if (rows[0]) return rows[0].show()
    this.panel.replaceChildren(note('当前分类和筛选条件下没有记录。'))
  }
  private pkg(root: string | null) {
    const g = this.graph
    const files = g.files.filter((f) => f.packageRoot === root)
    const pkg = g.packages.find((p) => p.root === root)
    const children = pages(files, (f) =>
      button(f.file + ' · ' + f.symbols + ' 声明', () => this.file(f.file), 'link'),
    )
    this.panel.replaceChildren(
      title(pkg?.name ?? root ?? loose),
      path(root ?? loose),
      note('包间箭头由被引用包指向使用包。具体影响以声明及其规则为准。'),
      groups(g.packageEdges, root, (n) => this.pkg(n)),
      fold('文件 · ' + files.length, children, true),
    )
  }
  private file(name: string) {
    const g = this.graph
    const declarations = this.catalog.byFile.get(name) ?? []
    const children = pages(declarations, (s) =>
      button(s.name + ' · ' + s.kind + ' · ' + s.line, () => this.inspect(s.id), 'link'),
    )
    const pkg = g.files.find((f) => f.file === name)?.packageRoot
    this.panel.replaceChildren(
      title(name),
      button('所属包 · ' + (pkg ?? loose), () => this.pkg(pkg ?? null), 'link'),
      groups(g.fileEdges, name, (n) => this.file(n)),
      fold('声明 · ' + declarations.length, children, true),
      fileRecords(this.catalog, name),
    )
  }

  inspect(id: SymbolId, ref?: ReferenceId, trail?: Trail) {
    this.tab = '符号'
    this.field.value = ''
    this.query = ''
    this.rows = this.entries()
    for (const button of this.tabs.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.textContent === this.tab))
    this.show(id)
    this.symbol(id, ref, trail)
  }
  private symbol(id: SymbolId, ref?: ReferenceId, trail?: Trail) {
    const c = this.catalog
    const s = c.symbols.get(id)
    if (!s) {
      this.panel.replaceChildren(note('此符号超出局部范围。'))
      return
    }
    const heading = box('node', title(s.name), chip(s.kind), chip('#' + id))
    const mark = c.mark(s.id)
    if (mark) heading.append(chip(mark, 'matched'))
    this.panel.replaceChildren(
      heading,
      button(location(s), () => this.file(s.file), 'link'),
    )
    if (ref !== undefined) this.panel.append(inspectReference(c, ref, this.pick))
    this.panel.append(
      surroundings(c, id, this.pick, trail),
      symbolRecords(c, id, this.pick),
      fileRecords(c, s.file),
    )
    this.panel.scrollTop = 0
  }
}
