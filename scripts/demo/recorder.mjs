import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// 在报告之外叠加讲解字幕和指针。截图只裁取当前视口，保留页面原本的布局和文字。
function annotate({ x, y, pulse, caption, step, zoom, focus }) {
  const doc = globalThis.document
  let layer = doc.getElementById('recording')
  if (!layer) {
    layer = doc.createElement('div')
    layer.id = 'recording'
    layer.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none'
    layer.innerHTML = `
      <footer style="position:absolute;width:1280px;height:84px;background:#102f32;color:white;
        transform-origin:top left;display:flex;align-items:center;padding:0 40px;gap:26px;
        font:600 26px 'Segoe UI','Microsoft YaHei',sans-serif">
        <span style="font:700 23px Consolas,monospace;color:#ff985f"></span>
        <i style="width:1px;height:28px;background:#537175"></i>
        <div></div>
        <b style="margin-left:auto;display:flex;gap:8px"></b>
      </footer>
      <svg width="76" height="76" style="position:absolute;overflow:visible;filter:drop-shadow(0 1px 2px #0003)">
        <circle cx="38" cy="38" fill="#ff85352a" stroke="#f5772a" stroke-width="3"/>
        <path d="M38 38l2 29 7-7 6 11 5-3-6-11 10-1Z" fill="#112e32" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
      </svg><div style="position:absolute;border-radius:8px;box-shadow:0 0 0 3px #ff8a42;background:#ffab630b"></div>`
    doc.body.append(layer)
  }
  const [strip, mouse, accent] = layer.children
  accent.hidden = !focus
  if (focus) {
    const r = doc.querySelector(focus).getBoundingClientRect()
    Object.assign(accent.style, {
      left: r.x - 5 + 'px',
      top: r.y - 4 + 'px',
      width: r.width + 10 + 'px',
      height: r.height + 8 + 'px',
    })
  }
  const [label, , title, progress] = strip.children
  label.textContent = step ? '0' + step + ' / 04' : 'GRAPH'
  title.textContent = caption
  progress.innerHTML = [1, 2, 3, 4]
    .map(
      (n) =>
        '<i style="height:5px;width:35px;border-radius:4px;background:' +
        (n <= step ? '#ff985f' : '#456568') +
        '"></i>',
    )
    .join('')
  const { left, top, scale } = zoom
  strip.style.transform = `translate(${left}px,${top + 756 * scale}px) scale(${scale})`
  mouse.style.transform = `translate(${x - 38}px,${y - 38}px) scale(${scale})`
  mouse.firstElementChild.setAttribute('r', pulse)
  mouse.firstElementChild.style.opacity = pulse ? '1' : '0'
  return globalThis.scrollY
}

export class Recorder {
  frames = []
  zoom = { left: 0, top: 0, scale: 1 }
  point = { x: 905, y: 350 }
  constructor(browser, dir) {
    this.browser = browser
    this.dir = dir
  }
  async expect(selector, ...tokens) {
    const text = await this.browser.evaluate(
      'document.querySelector(' + JSON.stringify(selector) + ').innerText',
    )
    for (const token of tokens) assert(text.includes(token), selector + ' is missing ' + token)
  }
  async tell(step, caption, seconds, focus) {
    this.focus = focus
    this.step = step
    this.caption = caption
    await this.frame(seconds)
    this.focus = undefined
  }
  // 静态预览只显示首帧，选用已经展开的真实依赖图作为封面。
  async cover(caption) {
    await this.tell(0, caption, 1.6)
    this.frames.unshift(this.frames.pop())
  }
  async frame(seconds, pulse = 0) {
    const { left: x, top, scale } = this.zoom
    const args = {
      ...this.point,
      pulse,
      focus: this.focus,
      step: this.step,
      caption: this.caption,
      zoom: this.zoom,
    }
    const offset = await this.browser.evaluate(
      '(' + annotate.toString() + ')(' + JSON.stringify(args) + ')',
    )
    const clip = { x, y: offset + top, width: 1280 * scale, height: 840 * scale, scale: 1 / scale }
    const { data } = await this.browser.send('Page.captureScreenshot', {
      clip,
      captureBeyondViewport: false,
    })
    const file = 'shot-' + this.frames.length + '.png'
    writeFileSync(join(this.dir, file), Buffer.from(data, 'base64'))
    this.frames.push({ file, seconds })
  }
  async move(x, y, steps = 11) {
    const start = this.point
    for (let i = 1; i <= steps; i++) {
      const t = (1 - Math.cos((Math.PI * i) / steps)) / 2
      this.point = { x: start.x + (x - start.x) * t, y: start.y + (y - start.y) * t }
      await this.browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...this.point })
      await this.frame(i === steps ? 0.24 : 0.04)
    }
  }
  async click(selector, text = '', steps = 11) {
    const { data: p } = await this.browser.act(
      ([css, part]) => {
        const item = [...globalThis.document.querySelectorAll(css)].find((node) =>
          node.innerText.includes(part),
        )
        if (!item) throw new Error(css + ' ' + part)
        const rect = item.getBoundingClientRect()
        return { x: rect.left + Math.min(rect.width * 0.6, 100), y: rect.top + rect.height * 0.63 }
      },
      [selector, text],
    )
    const { left, top, scale } = this.zoom
    assert(
      p.x > left && p.x < left + 1280 * scale && p.y > top && p.y < top + 756 * scale,
      'Off camera: ' + selector,
    )
    await this.move(p.x, p.y, steps)
    for (const radius of [9, 18, 27]) await this.frame(0.08, radius)
    for (const type of ['mousePressed', 'mouseReleased'])
      await this.browser.send('Input.dispatchMouseEvent', {
        type,
        button: 'left',
        clickCount: 1,
        ...this.point,
      })
    await this.browser.act(() => true)
  }
  async scroll(y) {
    const start = await this.browser.evaluate('scrollY')
    for (let i = 1; i <= 7; i++) {
      const next = start + ((y - start) * (1 - Math.cos((Math.PI * i) / 7))) / 2
      await this.browser.evaluate('scrollTo(0,' + Math.round(next) + ')')
      await this.frame(0.04)
    }
  }
  // 静止阅读时只写一帧，沿用录制时长。全片共享调色板，减少文字闪烁。
  encode(output) {
    const list = this.frames.map((f) => 'file ' + f.file + '\nduration ' + f.seconds).join('\n')
    writeFileSync(join(this.dir, 'frames.txt'), list + '\n')
    const palette =
      '[0:v]split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none:diff_mode=rectangle'
    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'concat',
        '-i',
        'frames.txt',
        '-filter_complex',
        palette,
        '-fps_mode',
        'vfr',
        '-loop',
        '0',
        '-final_delay',
        String(Math.round(this.frames.at(-1).seconds * 100)),
        output,
      ],
      { cwd: this.dir },
    )
  }
}
