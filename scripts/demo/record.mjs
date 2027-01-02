import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, statSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { offline } from '../../tests/m15/report-chromium.mjs'
import { driver } from '../../tests/m15/map-driver.mjs'
import { analyzeCommerce, writeDemoReports } from './commerce.ts'
import { Recorder } from './recorder.mjs'

// 字幕来自样例源码，录制前后分别验证查询和屏幕上的证据。不要从图里自动生成预期。
async function impact(movie) {
  // 浏览器触发 load 后才可能测到画布首屏尺寸。等实际布局完成再采集画面。
  const map = driver(movie.browser)
  await map.wait()
  await movie.expect('#counts', '4 个候选页面')
  await movie.tell(1, '折扣计算改动后，先看四个受影响页面', 1.9)
  await movie.click('.extra[aria-label$="/promotion"]')
  for (let i = 0; i < 7; i++) await movie.frame(0.06)
  await map.wait()
  await movie.expect('#world', 'DiscountPreview', 'PromotionPage')
  await movie.tell(2, '展开促销页的链路，经过 DiscountPreview 和 PromotionPage', 1.8)
  await movie.click('.vertex', 'DiscountPreview')
  await movie.tell(3, '聚焦 DiscountPreview，核对它对折扣函数的调用', 1.2)
  const point = await movie.browser.evaluate(`(()=>{
    const edge=document.querySelector('path.pick[aria-label$="→ DiscountPreview"]')
    const p=edge.getPointAtLength(edge.getTotalLength()/2).matrixTransform(edge.getScreenCTM())
    return [p.x,p.y]
  })()`)
  await movie.move(...point, 7)
  await movie.expect('#tip', 'previewPrice', '查看详情')
  await movie.tell(3, '调用处写的是 previewPrice。它和折扣函数有什么关系？', 1.2)
  await movie.click('#tip .open-detail', '', 3)
  await movie.expect(
    '#drawer',
    'discountedTotal → previewPrice',
    'apps/merchant/app.tsx:2',
    '@market/pricing',
  )
  await movie.move(915, 355, 5)
  await movie.tell(
    4,
    '第 2 行导入了 discountedTotal，取名为 previewPrice',
    3.32,
    '#drawer .binding > code',
  )
}

async function graph(movie) {
  const b = movie.browser
  await movie.tell(1, '在完整依赖图中搜索结算金额组件 OrderTotal', 0.92)
  await movie.click('.choice', '符号')
  await movie.click('.search')
  for (const text of 'OrderTotal') {
    await b.send('Input.insertText', { text })
    await movie.frame(0.12)
  }
  await movie.expect('.canvas', 'discountedTotal', 'OrderTotal', 'CheckoutPage')
  await movie.tell(2, '左边是折扣函数，右边是使用 OrderTotal 的结算页', 1.8)
  await movie.scroll(213)
  await movie.click('.toolbar button', '展开一层')
  await movie.expect('.downstream', '第 2 层', 'CheckoutPage → routes')
  movie.zoom = { left: 390, top: 184, scale: 0.675 }
  await movie.tell(3, '再展开一层，看到结算页连接的路由声明', 1.84)
  await movie.click('.downstream .neighbor > .link', 'CheckoutPage')
  await movie.expect('.center', 'CheckoutPage')
  await movie.expect('.upstream', 'PaymentButton', 'OrderTotal')
  await movie.cover('结算页用了哪些组件？它们在哪里被引用？')
  await movie.tell(4, '切到 CheckoutPage，展开支付按钮的 JSX 引用', 1.12)
  await movie.click('.upstream .neighbor:nth-of-type(2) summary')
  await movie.expect('.upstream', 'jsx', 'apps/storefront/app.tsx:13')
  await movie.move(775, 480, 6)
  await movie.frame(1.24)
  await movie.click('.upstream .fold .link', 'app.tsx:13')
  await movie.expect('.proof', 'PaymentButton', 'PayNow → Submit', 'app.tsx:13')
  movie.zoom = { left: 404, top: 20, scale: 0.65 }
  await movie.tell(
    4,
    '第 13 行的 Submit 经 PayNow 引入，指向 PaymentButton',
    3.28,
    '.binding > code',
  )
}

const dir = mkdtempSync(join(tmpdir(), 'depfox-record-'))
const { snapshot, discount } = analyzeCommerce()
assert.deepEqual(discount.pages, ['/cart', '/checkout', '/orders', '/promotion'])
const reports = writeDemoReports(snapshot)
console.log('Reports:', reports, 'Frames:', dir)
await offline(async (b) => {
  await b.size(1280, 840)
  await b.send('Emulation.setScrollbarsHidden', { hidden: true })
  for (const task of [impact, graph]) {
    const folder = join(dir, task.name)
    mkdirSync(folder)
    await b.open(reports[task.name])
    const movie = new Recorder(b, folder)
    await task(movie)
    movie.encode(folder + '.gif')
    console.log(task.name, movie.frames.length, 'frames', statSync(folder + '.gif').size, 'bytes')
  }
})
for (const file of ['impact.gif', 'graph.gif']) copyFileSync(join(dir, file), join('docs', file))
