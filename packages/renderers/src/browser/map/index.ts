import { Network, selectScope } from './network.ts'
import { ProjectionPlan } from './projection.ts'
import { disclosure, type Scene, type Disclosure } from './cards.ts'
import { layout, type Layout } from './layout.ts'
import { Camera, type Frame } from './camera.ts'
import { paint, highlight } from './paint.ts'
import { controls, lookup, type Controls } from './controls.ts'
import { Evidence } from './evidence.ts'
import { Tooltip } from './tooltip.ts'
import { ExpansionHistory } from './history.ts'
import { Drawer } from './drawer.ts'
import { exceptions } from '../impact.ts'
import { button } from '../dom.ts'
import type { Report } from '../../model.ts'
import type { Catalog } from '../catalog.ts'

export class ImpactMap {
  readonly ui: Controls
  private net: Network
  private plan: ProjectionPlan
  private scene!: Scene
  private positions?: Layout
  private history = new ExpansionHistory()
  private scopes = new Map<string, ExpansionHistory>()
  private camera: Camera
  private tip: Tooltip
  private drawer: Drawer
  private evidence: Evidence
  private issues: HTMLElement
  private saved?: Frame | undefined
  private focus = ''
  private found = ''
  private resize: ResizeObserver

  constructor(data: Report, catalog: Catalog) {
    this.net = new Network(data.propagation!, data.impact!, data.graph)
    this.ui = controls(this.net)
    const { canvas, world, one } = this.ui
    this.camera = new Camera(canvas, world, one)
    this.plan = new ProjectionPlan(selectScope(this.net, -1, -1))
    this.evidence = new Evidence(this.net, catalog)
    this.drawer = new Drawer(this.evidence, () => this.dismiss())
    this.ui.body.append(this.drawer.root)
    const issues = exceptions(this.net.result)
    this.issues = issues.body
    this.ui.gaps.hidden = !issues.count
    this.ui.gaps.textContent = issues.label
    this.ui.gaps.onclick = () => this.inspect('issues')
    this.ui.info.onclick = () => this.inspect(this.focus || this.found)
    this.tip = new Tooltip(
      world,
      this.evidence,
      () => this.scene,
      (key) => this.inspect(key),
    )
    canvas.append(this.tip.tip)
    this.listen()
    this.resize = new ResizeObserver(() => {
      if (!canvas.clientWidth) return
      if (!this.positions) {
        this.draw()
        return
      }
      if (!this.camera.frame.manual) this.fit()
    })
    this.resize.observe(canvas)
  }
  private listen() {
    const ui = this.ui
    ui.route.onchange = ui.feat.onchange = () => this.filter()
    ui.reset.onclick = () => {
      this.scopes.clear()
      ui.route.value = ui.feat.value = '-1'
      this.filter(true)
    }
    ui.clear.onclick = () => this.mark('')
    ui.fit.onclick = () => this.fit()
    ui.minus.onclick = () => this.camera.zoom(0.82)
    ui.plus.onclick = () => this.camera.zoom(1.22)
    ui.one.onclick = () => this.camera.zoom(1 / this.camera.frame.z)
    ui.undo.onclick = () => this.undo()
    ui.collapse.onclick = () => {
      this.history = new ExpansionHistory()
      this.focus = this.found = ''
      this.draw('')
    }
    ui.world.onclick = (e) => this.activate(e.target)
    ui.canvas.addEventListener('wheel', (e) => {
      if (!this.tip.tip.contains(e.target as Node)) this.tip.hide()
    })
    ui.canvas.addEventListener('pointerdown', (e) => {
      if (!this.tip.tip.contains(e.target as Node)) this.tip.hide()
    })
    this.keyboard()
    lookup(
      ui,
      () => this.plan.scope,
      (k) => this.locate(k),
    )
  }
  private keyboard() {
    const ui = this.ui
    document.addEventListener('keydown', (e) => {
      if (!ui.root.isConnected) return
      const target = e.target
      if (
        e.key.toLowerCase() === 'i' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        target instanceof Element &&
        target.matches('.vertex,.pick')
      ) {
        const key = target.getAttribute('data-id') ?? target.getAttribute('data-edge')
        if (key) this.inspect(key)
        return
      }
      if ((e.target as Element).matches?.('.pick') && ['Enter', ' '].includes(e.key)) {
        e.preventDefault()
        this.activate(e.target)
        return
      }
      if (e.key !== 'Escape') return
      if (!ui.results.hidden) {
        ui.results.hidden = true
        return
      }
      if (!this.tip.tip.hidden) return this.tip.hide()
      if (this.drawer.key) return this.dismiss()
      if (this.focus || this.found) return this.mark('')
      this.undo()
    })
  }
  private inspect(key: string) {
    this.tip.hide()
    const first = !this.drawer.key
    if (!this.drawer.show(key, this.scene, this.issues)) return
    // 详情占用一部分画布。适配状态由 ResizeObserver 调整，手动视口仅平移到能看到对象。
    const camera = this.camera
    if (first) this.saved = camera.frame
    this.highlight()
    if (!camera.frame.manual) return
    const target = this.ui.world.querySelector('.inspecting')
    if (!target) return
    const a = target.getBoundingClientRect()
    const b = this.ui.canvas.getBoundingClientRect()
    const dx = Math.max(b.left + 16 - a.left, Math.min(0, b.right - 16 - a.right))
    const dy = Math.max(b.top + 46 - a.top, Math.min(0, b.bottom - 50 - a.bottom))
    camera.set({ ...camera.frame, x: camera.frame.x + dx, y: camera.frame.y + dy })
  }
  private dismiss() {
    this.tip.hide()
    this.drawer.hide()
    this.highlight()
    if (this.saved) this.camera.set(this.saved)
    this.saved = undefined
  }
  private filter(reset = false) {
    if (this.drawer.key) this.dismiss()
    const { route, feat, results, search } = this.ui,
      s = this.plan.scope
    if (!reset) this.scopes.set(s.route + '/' + s.feature, this.history)
    this.history = this.scopes.get(route.value + '/' + feat.value) ?? new ExpansionHistory()
    this.plan = new ProjectionPlan(selectScope(this.net, Number(route.value), Number(feat.value)))
    this.focus = this.found = search.value = ''
    results.hidden = true
    this.draw()
  }
  private mark(key: string) {
    this.tip.hide()
    this.found = ''
    this.focus = key === this.focus ? '' : key
    this.highlight()
  }
  private highlight() {
    const { world, clear } = this.ui
    if (!this.scene.nodes.has(this.focus) && !this.scene.edges.has(this.focus)) this.focus = ''
    highlight(world, this.scene, this.focus, this.found)
    clear.hidden = !this.focus && !this.found
    const active = this.focus || this.found
    const key = this.drawer.key
    for (const el of world.querySelectorAll<HTMLElement>('.vertex,path.real'))
      el.classList.toggle('inspecting', !!key && (el.dataset.id ?? el.dataset.edge) === key)
    this.ui.info.hidden = !active || active === key || !this.evidence.detail(this.scene, active)
    this.ui.info.textContent = key ? '查看聚焦对象' : '查看详情'
    world.querySelector('.inspect-shortcut')?.remove()
    const rect = this.positions?.rects.get(active)
    if (!rect || active === key) return
    const shortcut = button('i', () => this.inspect(active), 'inspect-shortcut')
    shortcut.setAttribute('aria-label', '查看节点详情')
    shortcut.style.left = rect.x + rect.w + 'px'
    shortcut.style.top = rect.y + 'px'
    world.append(shortcut)
  }
  private undo() {
    const key = [...this.history.open.keys()].at(-1)
    if (key) this.close(key)
  }
  private close(key: string) {
    this.found = ''
    this.draw('', this.history.remove(key))
  }
  private activate(target: EventTarget | null) {
    if (!(target instanceof Element)) return
    const hit = target.closest<HTMLElement>('[data-fold],[data-id],[data-edge]')
    if (!hit) return
    const { fold, id, edge } = hit.dataset
    if (fold) return this.close(fold)
    const item = id ? this.scene.nodes.get(id) : this.scene.edges.get(edge!)
    if (!item) return
    if (!item.action) return this.mark((id ?? edge)!)
    this.history.add(item.action, this.camera.frame)
    this.draw(item.action.key)
  }
  private fit() {
    if (!this.positions) return
    this.tip.hide()
    this.camera.set(this.camera.fit(this.positions))
  }
  private draw(key?: string, restore?: Frame) {
    this.tip.hide()
    // 结构变化时重新计算画布；已移出可见范围的对象不能留下过期证据。
    this.saved = undefined
    const previous = key === undefined ? undefined : this.positions
    const scene = (this.scene = this.plan.project(this.history.open))
    const next = (this.positions = layout(scene))
    const picked = this.drawer.key
    if (picked && !this.drawer.show(picked, scene, this.issues)) this.drawer.hide()
    paint(this.ui.world, scene, next)
    this.status()
    this.highlight()
    const area = key ? next.areas.get(key) : undefined
    const local = area && this.camera.frame.manual
    const frame = restore ?? this.camera.fit(local ? area : next, !!local)
    this.camera.move(previous, next, frame)
  }
  private status() {
    const { scope, nodes, edges } = this.scene,
      ui = this.ui
    ui.notice.hidden = nodes.size > 0
    ui.route.classList.toggle('active', scope.route >= 0)
    ui.feat.classList.toggle('active', scope.feature >= 0)
    const starts = this.net.roots.filter((group) => group.some((k) => scope.start.has(k))).length
    const features = new Set([...scope.labels.values()].flat()).size
    ui.counts.textContent =
      starts + ' 组起点　' + features + ' 个功能　' + scope.pages.size + ' 个候选页面'
    ui.collapse.hidden = !this.history.open.size
    ui.undo.hidden = this.history.open.size < 2
    const links = [...edges.values()]
    ui.loop.hidden = !links.some((e) => e.back)
    ui.warn.hidden = !links.some((e) => e.warn)
    ui.reach.hidden = !links.some((e) => e.partial)
  }
  private locate(state: number) {
    const k = this.net.group(state)
    const add = (a: Disclosure) => this.history.add(a, this.camera.frame)
    // 定位到折叠的端口时也走正常的展开路径，确保可逐层返回。
    for (const [exit, ports] of this.plan.wide) {
      if (!ports.includes(k) && !ports.some((t) => this.plan.scope.prior(t).includes(k))) continue
      const block = 'b' + exit
      if (!this.scene.nodes.has(block) && !this.history.open.has(block))
        add(disclosure('find' + exit, '', '定位汇入', [exit]))
      const fan = this.plan.project(this.history.open).nodes.get(block)
      if (fan?.action) add(fan.action)
      const group = [...this.plan.project(this.history.open).nodes.values()].find(
        (n) =>
          n.owner === block &&
          n.type === 'group' &&
          n.states.some(
            (a) => this.net.group(a) === k || this.plan.scope.prior(this.net.group(a)).includes(k),
          ),
      )
      if (group?.action) add(group.action)
      break
    }
    let view = this.plan.project(this.history.open)
    if (![...view.nodes.values()].some((n) => n.states.includes(state))) {
      add(disclosure('find' + k, '', '定位声明', [k]))
      view = this.plan.project(this.history.open)
    }
    const cycle = view.nodes.get('s' + k)
    if (cycle?.type === 'cycle' && cycle.action) add(cycle.action)
    this.focus = ''
    this.draw()
    const n = [...this.scene.nodes.values()].find((n) => n.states.includes(state))
    if (!n) return
    this.found = n.id
    this.highlight()
    this.camera.set(this.camera.fit(this.positions!.rects.get(n.id)!, true, 1))
  }
}
