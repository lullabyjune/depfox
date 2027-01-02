import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// Measure the paths rendered by Chromium. Checking endpoints alone misses an
// edge that passes through the label of an unrelated declaration.
const geometry = () => {
  const cards = [...globalThis.document.querySelectorAll('.vertex')].map((n) => ({
    id: n.dataset.id,
    name: n.querySelector('b').textContent,
    x: n.offsetLeft,
    y: n.offsetTop,
    r: n.offsetLeft + n.offsetWidth,
    b: n.offsetTop + n.offsetHeight,
    rect: n.getBoundingClientRect(),
  }))
  const canvas = globalThis.document.querySelector('#canvas').getBoundingClientRect()
  const missed = cards.filter(
    (n) =>
      n.rect.left < canvas.left - 1 ||
      n.rect.right > canvas.right + 1 ||
      n.rect.top < canvas.top - 1 ||
      n.rect.bottom > canvas.bottom + 1,
  )
  const errors = []
  const paths = [...globalThis.document.querySelectorAll('path.real')]
  for (const path of paths) {
    const [s, t] = path.dataset.edge.split('|')
    const a = cards.find((k) => k.id === s),
      b = cards.find((k) => k.id === t)
    if (!path.matches('.back') && a.r >= b.x) errors.push('backwards ' + a.name + ' ' + b.name)
    const lane = path.getTotalLength()
    for (let i = 0; i < lane; i += 4) {
      const p = path.getPointAtLength(i)
      const hit = cards.find(
        (k) =>
          k.id !== s &&
          k.id !== t &&
          k.x + 1 < p.x &&
          k.r - 1 > p.x &&
          k.y + 1 < p.y &&
          k.b - 1 > p.y,
      )
      if (!hit) continue
      const point = [Math.round(p.x), Math.round(p.y)]
      const back = path.matches('.back')
      errors.push({ from: a.name, to: b.name, crosses: hit.name, point, back })
      break
    }
  }
  const overlaps = cards.filter((a) =>
    cards.some((b) => a.id !== b.id && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b),
  )
  return {
    clipped: missed.length,
    depth: globalThis.document.querySelectorAll('.cap').length,
    overlaps: overlaps.length,
    errors,
    nodes: cards.length,
    edges: paths.length,
  }
}

export function driver(b) {
  const ev = (x) => b.evaluate(x)
  const run = async (fn, a) => (await b.act(fn, a)).data
  const wait = async () => {
    // 详情开关触发 ResizeObserver 适配，期间没有展开动画，ready 可能一直是 1。
    // 先等浏览器绘制新视口，再用屏幕坐标选择下一个操作目标。
    await b.afterPaint()
    for (let i = 0; i < 120; i++) {
      if (await ev('globalThis.document.querySelector("#canvas").dataset.ready==="1"')) return
      await delay(25)
    }
    throw Error('layout ' + JSON.stringify(b.errors).slice(0, 250))
  }
  const count = (q) => ev('globalThis.document.querySelectorAll(' + JSON.stringify(q) + ').length')

  const move = pointer(b, run)
  const click = async (q, text) => {
    const pos = await move(q, text)
    for (const type of ['mousePressed', 'mouseReleased'])
      await b.send('Input.dispatchMouseEvent', { type, ...pos, button: 'left', clickCount: 1 })
    await wait()
  }
  const select = async (q, label) => {
    await run(
      ([q, label]) => {
        const s = globalThis.document.querySelector(q)
        s.value = [...s.options].find((o) => o.innerText === label).value
        s.dispatchEvent(new globalThis.Event('change'))
      },
      [q, label],
    )
    await wait()
  }
  const names = async () =>
    ev('[...globalThis.document.querySelectorAll(".vertex b")].map(x=>x.textContent).sort()')
  const zoom = async () => ev('parseInt(globalThis.document.querySelector("#one").innerText)')

  const stages = []
  const stage = async (name, depth) => {
    const metrics = await run(geometry)
    assert.equal(metrics.depth, depth, name)
    assert.equal(metrics.overlaps, 0, name)
    assert.equal(metrics.clipped, 0, name)
    assert.deepEqual(metrics.errors, [], name)
    stages.push({ name, depth, nodes: metrics.nodes, edges: metrics.edges, zoom: await zoom() })
    return names()
  }
  return { ev, run, wait, move, click, count, select, names, zoom, stage, stages }
}

function pointer(b, run) {
  return async (q, text = '') => {
    const pos = await run(
      ([q, text]) => {
        const el = [...globalThis.document.querySelectorAll(q)].find(
          (x) => !text || (x.getAttribute('aria-label') || x.innerText).includes(text),
        )
        if (!el) throw Error('Missing ' + q + ' ' + text)
        const r = el.getBoundingClientRect()
        if (el.matches('path')) {
          for (const s of [0.5, 0.7, 0.3, 0.8, 0.2, 0.9, 0.1]) {
            const p = el
              .getPointAtLength(el.getTotalLength() * s)
              .matrixTransform(el.getScreenCTM())
            if (globalThis.document.elementFromPoint(p.x, p.y) === el) return { x: p.x, y: p.y }
          }
          throw Error('No accessible segment ' + text)
        }
        const x = r.left + r.width / 2,
          y = r.top + r.height / 2
        const hit = globalThis.document.elementFromPoint(x, y)
        if (!el.contains(hit)) throw Error('obscured ' + q + ' by ' + hit?.outerHTML?.slice(0, 100))
        return { x, y }
      },
      [q, text],
    )
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pos })
    return pos
  }
}
