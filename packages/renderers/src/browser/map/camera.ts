import type { Layout, Rect, Point, Size } from './layout.ts'
export type Frame = Point & { z: number; manual: boolean }
const lerp = (x: number, y: number, t: number) => x + (y - x) * t
const center = (r: Size & Partial<Point>) => ({ x: (r.x ?? 0) + r.w / 2, y: (r.y ?? 0) + r.h / 2 })

export class Camera {
  frame: Frame = { x: 0, y: 0, z: 1, manual: false }
  private animation = 0
  private finish: (() => void) | undefined
  constructor(
    readonly canvas: HTMLElement,
    readonly world: HTMLElement,
    private scale: HTMLElement,
  ) {
    this.gestures()
  }
  private gestures() {
    let drag: Point | undefined
    const canvas = this.canvas
    canvas.addEventListener(
      'wheel',
      (e) => {
        if ((e.target as Element).closest('aside')) return
        e.preventDefault()
        const b = canvas.getBoundingClientRect()
        this.zoom(Math.exp(-e.deltaY * 0.00175), e.clientX - b.left, e.clientY - b.top)
      },
      { passive: false },
    )
    canvas.onpointerdown = (e) => {
      if ((e.target as Element).closest('button,aside,.pick') || e.button !== 0) return
      drag = { x: e.clientX - this.frame.x, y: e.clientY - this.frame.y }
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove = (e) => {
      if (!drag) return
      this.set({ z: this.frame.z, x: e.clientX - drag.x, y: e.clientY - drag.y, manual: true })
    }
    canvas.onlostpointercapture = () => {
      drag = undefined
    }
  }
  fit(area: Size & Partial<Point>, manual = false, min = 0): Frame {
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight
    const mobile = width <= 970
    const top = mobile ? 72 : 49,
      bottom = mobile ? 88 : 60
    const limit = manual ? this.frame.z : 1.32
    const z = Math.max(
      min,
      Math.min(limit, (width - (mobile ? 20 : 58)) / area.w, (height - top - bottom) / area.h),
    )
    const p = center(area)
    return { z, x: width / 2 - p.x * z, y: (height + top - bottom) / 2 - p.y * z, manual }
  }
  private update(f: Frame) {
    this.frame = f
    this.world.style.transform = 'translate(' + f.x + 'px,' + f.y + 'px) scale(' + f.z + ')'
    this.world.classList.toggle('far', f.z < 0.63)
    this.world.style.setProperty('--labelScale', String(Math.max(1, Math.min(1.95, 0.78 / f.z))))
    this.scale.textContent = Math.round(f.z * 100) + '%'
  }
  zoom(factor: number, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
    if (this.canvas.dataset.ready !== '1') return
    const f = this.frame,
      z = Math.min(4, Math.max(0.001, f.z * factor))
    this.set({ z, x: x - ((x - f.x) * z) / f.z, y: y - ((y - f.y) * z) / f.z, manual: true })
  }
  set(f: Frame) {
    cancelAnimationFrame(this.animation)
    // 点击适配或改变窗口尺寸也会打断过渡。清除旧位移和透明度后再更新视口。
    this.finish?.()
    this.finish = undefined
    this.update(f)
    this.canvas.dataset.ready = '1'
    this.world.classList.remove('moving')
  }

  // 屏幕坐标和缩放共享动画时钟，避免布局扩大且缩放变小时节点先越界再折返。
  move(old: Layout | undefined, l: Layout, target: Frame) {
    cancelAnimationFrame(this.animation)
    this.finish = undefined
    if (!old || matchMedia('(prefers-reduced-motion: reduce)').matches) return this.set(target)
    const initial = this.frame
    const start = performance.now()
    const apply = interpolation(this.world, old, l)
    this.finish = () => apply(0, 1)
    this.canvas.dataset.ready = '0'
    this.world.classList.add('moving')
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 310))
      const q = t * t * (3 - 2 * t)
      const z = lerp(initial.z, target.z, q)
      this.update({
        z,
        x: lerp(initial.x, target.x, q),
        y: lerp(initial.y, target.y, q),
        manual: target.manual,
      })
      apply((initial.z * (1 - q)) / z, q)
      if (t < 1) {
        this.animation = requestAnimationFrame(tick)
        return
      }
      this.set(target)
    }
    tick(start)
  }
}

function interpolation(world: HTMLElement, old: Layout, l: Layout) {
  const fresh: Element[] = [...world.querySelectorAll('.cap,.extra,.risk,.box')]
  const moved = new Map<string, Point>()
  const cards = new Map<HTMLElement, Point>()
  for (const el of world.querySelectorAll<HTMLElement>('[data-id]')) {
    const id = el.dataset.id!
    const prior = old.rects.get(id)
    if (!prior) {
      fresh.push(el)
      continue
    }
    const dest: Rect = l.rects.get(id)!
    const shift = { x: prior.x - dest.x, y: prior.y - dest.y }
    cards.set(el, shift)
    moved.set(id, shift)
  }
  const lines: Array<(k: number) => void> = []
  for (const el of world.querySelectorAll('path.real')) {
    const id = el.getAttribute('data-edge')!
    const [from, to] = id.split('|')
    const a = moved.get(from!),
      b = moved.get(to!)
    const { p, q, path } = l.links.get(id)!
    if (!a || !b) {
      fresh.push(el)
      continue
    }
    lines.push((k) => {
      if (k === 0) {
        el.setAttribute('d', path)
        return
      }
      const x = p.x + a.x * k,
        y = p.y + a.y * k,
        u = q.x + b.x * k,
        w = q.y + b.y * k
      const mid = (x + u) / 2
      el.setAttribute('d', `M${x},${y} C${mid},${y} ${mid},${w} ${u},${w}`)
    })
  }
  return (k: number, t: number) => {
    for (const [el, p] of cards)
      el.style.transform = k ? 'translate(' + p.x * k + 'px,' + p.y * k + 'px)' : ''
    for (const line of lines) line(k)
    for (const el of fresh)
      (el as HTMLElement).style.opacity = t === 1 ? '' : String(Math.max(0, t * 1.7 - 0.7))
  }
}
