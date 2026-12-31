import type { ReadDiagnostic, ReferenceId, SymbolId } from '@depfox/core'
import {
  factOf,
  inputFiles,
  location,
  selector,
  targetOf,
  type ImpactResult,
  type Origin,
  type Trail,
} from '../model.ts'
import {
  box,
  button,
  card,
  chip,
  el,
  factCard,
  fold,
  mono,
  note,
  pages,
  path,
  search,
  select,
  summary,
  title,
  warning,
} from './dom.ts'

type Jump = (symbol: SymbolId, ref?: ReferenceId, trail?: Trail) => void
type Entry = { tab: string; label: string; hint: string; status: string; open: () => HTMLElement }

function trace(trail: Trail, jump: Jump) {
  const steps = box('steps')
  for (const { symbol, via } of trail.path) {
    const step = box('step')
    if (via) {
      const inspect = button('引用 #' + via.id, () => jump(symbol.id, via.id, trail), 'link')
      step.append(box('via', chip(via.usage), mono(via.local), inspect), path(location(via)))
      if (via.binding)
        step.append(
          note(
            '导入 ' +
              via.binding.imported +
              ' → ' +
              via.binding.local +
              ' · ' +
              location(via.binding),
          ),
        )
    }
    const inspect = button('在图中查看 →', () => jump(symbol.id, undefined, trail), 'link')
    step.append(
      box('node', el('strong', '', symbol.name), chip(symbol.kind), inspect),
      path(location(symbol)),
    )
    steps.append(step)
  }
  const fact = factOf(trail)
  if (fact.evidence !== undefined) {
    steps.append(
      button('挂载引用 #' + fact.evidence, () => jump(fact.symbol, fact.evidence, trail), 'link'),
    )
  }
  return box(
    'detail',
    title(targetOf(trail)),
    note('代表路径 · 由改动指向使用者，可能存在其他路径'),
    steps,
    factCard(fact),
  )
}

function originEntries(o: Origin, r: ImpactResult) {
  return [...o.featurePathIds.map((i) => r.featurePaths[i]!), ...o.pathIds.map((i) => r.paths[i]!)]
}

function byOrigin(o: Origin, r: ImpactResult, jump: Jump) {
  const panel = box('detail', title(selector(o.input)), chip(o.status, o.status))
  const trails = originEntries(o, r)
  for (const id of o.ids) {
    const symbol = r.symbols.find((s) => s.id === id)
    if (symbol) panel.append(button(symbol.name + ' · ' + location(symbol), () => jump(id), 'link'))
  }
  if (!trails.length) panel.append(note('此起点没有已确认的功能或页面。请结合分析范围与诊断核对。'))
  if (o.diagnostics.length) panel.append(pages(o.diagnostics, warning))
  if (trails.length)
    panel.append(
      pages(
        trails,
        (item, i) =>
          fold(targetOf(item) + ' · ' + location(factOf(item)), trace(item, jump), i === 0),
        6,
      ),
    )
  return panel
}

function endpoints(o: Origin, r: ImpactResult, index: number, jump: Jump): Entry[] {
  const from = '起点 ' + (index + 1) + ' · ' + selector(o.input)
  const rows = originEntries(o, r).map((trail): Entry => ({
    tab: 'feature' in trail ? '功能' : '页面',
    label: targetOf(trail),
    hint: from + ' · ' + location(factOf(trail)),
    status: o.status,
    open: () => box('result', note(from), trace(trail, jump), ...o.diagnostics.map(warning)),
  }))
  rows.push({
    tab: '起点',
    label: from,
    hint: [...o.features, ...o.pages].join(' · ') || o.status,
    status: o.status,
    open: () => byOrigin(o, r, jump),
  })
  return rows
}

function gaps(r: ImpactResult): Entry[] {
  const rows: Entry[] = []
  const known = new Set<string>()
  function add(items: readonly ReadDiagnostic[], scope: string, status = 'incomplete') {
    for (const d of items) {
      known.add(JSON.stringify(d))
      rows.push({
        tab: '诊断',
        label: d.code,
        hint: scope + ' · ' + location(d),
        status,
        open: () => box('detail', title(scope), warning(d)),
      })
    }
  }
  add(r.graphDiagnostics, '全图')
  for (const [i, o] of r.origins.entries())
    add(o.diagnostics, '起点 ' + (i + 1) + ' · ' + selector(o.input), o.status)
  add(r.changes?.diagnostics ?? [], '变化来源')
  // SDK callers can also supply diagnostics without a Changes artifact.
  add(
    r.diagnostics.filter((d) => !known.has(JSON.stringify(d))),
    '查询',
  )
  return rows
}

function metadata(r: ImpactResult): Entry[] {
  return (r.changes?.metadata ?? []).map((m) => ({
    tab: '标注',
    label: m.file,
    hint: m.only ? '仅功能标注' : '功能标注与源码混合变化',
    status: r.status,
    open: () =>
      box(
        'detail',
        title(m.file),
        note('标注变化独立记录，不能据此判断运行行为已改变。'),
        ...m.before.map((t) =>
          box(
            'record',
            chip('移除'),
            mono(t.key + ' · ' + t.name),
            note(t.declaration + ' · ' + m.file + ':' + t.line),
          ),
        ),
        ...m.after.map((t) =>
          box(
            'record',
            chip('新增', 'matched'),
            mono(t.key + ' · ' + t.name),
            note(t.declaration + ' · ' + m.file + ':' + t.line),
          ),
        ),
      ),
  }))
}

function overview(r: ImpactResult) {
  const inputs = inputFiles(r)
  const scope = r.scope.roots.join(', ')
  const target = r.source.kind === 'workspace' ? '当前工作区' : r.source.head?.slice(0, 10)
  const range = r.changes ? r.changes.mergeBase.slice(0, 10) + ' → ' + target : '选择器 · ' + target
  const label =
    range +
    ' · 范围 ' +
    scope +
    ' · ' +
    inputs.length +
    ' 个输入文件 · ' +
    r.symbols.length +
    ' 个受影响声明'
  const body = box('records', note('输入文件'), pages(inputs, path))
  if (r.files.length) body.append(note('涉及文件'), pages(r.files, path))
  if (r.changes?.history?.length)
    body.append(
      note('旧侧位置'),
      pages(r.changes.history, (h) =>
        box('record', mono(h.name), path(location(h)), note(h.reason)),
      ),
    )
  return fold(label, body)
}

export class Impact {
  readonly root = box('impact')
  private readonly list = box('list')
  private readonly detail = box('panel')
  private readonly tabs = box('tabs')
  private readonly rows: Entry[]
  private tab: string
  private filter = ''
  private query = ''
  constructor(r: ImpactResult, jump: Jump) {
    this.rows = [
      ...r.origins.flatMap((o, i) => endpoints(o, r, i, jump)),
      ...metadata(r),
      ...gaps(r),
    ]
    const options = ['功能', '页面', '起点', '标注', '诊断']
    this.tab = options.find((t) => this.rows.some((e) => e.tab === t)) ?? '起点'
    for (const tab of options) {
      const count = this.rows.filter((e) => e.tab === tab).length
      if (!count && tab === '标注') continue
      const b = button(
        tab + ' ' + count,
        () => {
          this.tab = tab
          this.display()
        },
        'choice',
      )
      b.dataset.tab = tab
      this.tabs.append(b)
    }
    const metrics = summary([
      ['改动起点', r.origins.length],
      ['功能', r.features.length],
      ['候选页面', r.pages.length],
      ['涉及文件', r.files.length],
      ['诊断', r.diagnostics.length],
    ])
    const field = search('搜索功能、页面、起点或诊断', (v) => {
      this.query = v
      this.display()
    })
    const filter = select('全部状态', ['matched', 'incomplete', 'zero', 'out-of-scope'], (v) => {
      this.filter = v
      this.display()
    })
    const pane = box('pane', this.tabs, box('filters', field, filter), this.list)
    const active = [r.targets.features ? '功能' : '', r.targets.pages ? '页面' : ''].filter(Boolean)
    this.root.append(
      metrics,
      overview(r),
      note(
        '静态候选 · 启用目标 ' +
          (active.join(' / ') || '无') +
          '。下方按起点和实际声明或挂载分别列出证据。',
      ),
      box('split', pane, this.detail),
    )
    this.display()
  }
  private display() {
    for (const node of this.tabs.querySelectorAll('button'))
      node.setAttribute('aria-pressed', String(this.tab === node.dataset.tab))
    const rows = this.rows.filter(
      (e) =>
        e.tab === this.tab &&
        (!this.filter || e.status === this.filter) &&
        (e.label + ' ' + e.hint).toLowerCase().includes(this.query),
    )
    const show = (entry: Entry) => this.detail.replaceChildren(entry.open())
    const content = pages(rows, (e, i) => {
      const b = card(
        e.label,
        e.hint,
        () => {
          for (const other of this.list.querySelectorAll('.card'))
            other.setAttribute('aria-pressed', 'false')
          b.setAttribute('aria-pressed', 'true')
          show(e)
        },
        i === 0,
      )
      b.append(chip(e.status, e.status))
      return b
    })
    this.list.replaceChildren(content)
    const first = rows[0]
    if (first) return show(first)
    this.detail.replaceChildren(note('当前分类和筛选条件下没有记录。'))
  }
}
