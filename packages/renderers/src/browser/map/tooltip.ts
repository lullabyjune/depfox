import { el, box, button } from '../dom.ts'
import type { Detail, Evidence } from './evidence.ts'
import type { Scene } from './cards.ts'

function rows(list: [string, string][]) {
  return list.map(([name, loc]) => box('sym', el('code', '', name), el('span', '', loc)))
}
export class Tooltip {
  private anchor: Element | undefined
  private timer = 0
  private activeKey = ''
  readonly tip = el('aside', '')
  constructor(
    private world: HTMLElement,
    private evidence: Evidence,
    private current: () => Scene,
    private open: (key: string) => void,
  ) {
    this.tip.id = 'tip'
    this.tip.hidden = true
    world.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'touch') this.schedule(e.target)
    })
    world.addEventListener('focusin', (e) => {
      if ((e.target as Element).matches(':focus-visible')) this.schedule(e.target)
    })
    world.addEventListener('pointerout', (e) => {
      if (this.anchor?.contains(e.relatedTarget as Node | null)) return
      this.depart()
    })
    world.addEventListener('focusout', () => this.depart())
    this.tip.onpointerenter = () => clearTimeout(this.timer)
    this.tip.onpointerleave = () => this.depart()
  }
  hide() {
    clearTimeout(this.timer)
    this.activeKey = ''
    this.anchor = undefined
    this.tip.hidden = true
    for (const n of this.world.querySelectorAll('.end')) n.classList.remove('end')
  }
  private depart() {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.hide(), 230)
  }
  private schedule(target: EventTarget | null) {
    if (!(target instanceof Element) || this.world.classList.contains('moving')) return
    const anchor = target.closest<HTMLElement>('[data-id],[data-edge]')
    if (!anchor) return
    clearTimeout(this.timer)
    if (anchor === this.anchor && !this.tip.hidden) return
    // 鼠标经过相邻卡片移入浮层时，不让刚出现的详情入口提前消失。
    this.timer = window.setTimeout(() => {
      this.hide()
      this.anchor = anchor
      this.inspect(anchor)
    }, 150)
  }
  private inspect(anchor: HTMLElement) {
    const scene = this.current()
    this.activeKey = anchor.dataset.id ?? anchor.dataset.edge!
    const edge = scene.edges.get(this.activeKey)
    if (edge)
      for (const id of [edge.from, edge.to])
        this.world.querySelector('[data-id="' + id + '"]')?.classList.add('end')
    const info = this.evidence.detail(scene, this.activeKey)
    if (info) this.show(info)
  }
  private show({ title, where, hint, sections }: Detail) {
    const more = button('查看详情', () => this.open(this.activeKey), 'open-detail')
    const head = box('tiphead', el('b', '', title), more, el('code', '', where))
    this.tip.replaceChildren(head)
    this.tip.hidden = false
    if (hint) this.tip.append(box('part', hint))
    for (const [label, list] of sections) {
      const bar = box('tabs', el('strong', '', label + ' · ' + list.length))
      if (list.length > 3) bar.append(el('span', '', '另有 ' + (list.length - 3) + ' 项'))
      this.tip.append(box('part', bar, ...rows(list.slice(0, 3))))
    }
    this.place()
  }
  private place() {
    const b = this.tip.parentElement!.getBoundingClientRect()
    const r = this.anchor!.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = this.tip
    let x = r.left + r.width / 2 - b.left - w / 2,
      y = r.top - b.top - h - 10
    if (y < 6) y = r.bottom - b.top + 10
    if (y + h > b.height - 7) {
      y = Math.max(7, b.height - h - 8)
      x = r.right + w < b.right ? r.right - b.left + 9 : r.left - b.left - w - 9
    }
    this.tip.style.left = Math.max(7, Math.min(x, b.width - w - 7)) + 'px'
    this.tip.style.top = y + 'px'
  }
}
