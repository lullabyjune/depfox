import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { offline } from './report-chromium.mjs'
import { verifyMap } from './map-browser.mjs'
import { verifyBranches } from './map-cases.mjs'
import { driver } from './map-driver.mjs'
import { analyzeCommerce, writeDemoReports } from '../../scripts/demo/commerce.ts'
import {
  cli,
  entry,
  fixture,
  json,
  reports,
  verifyImpact,
  payload,
  route,
} from './report-fixture.mjs'
import { daily, fixture as enterprise, reportRoot } from '../enterprise/project.mjs'

// Only the self-contained HTML files reach Chromium. No browser profile,
// source files, server, permissions or network are shared with the analyzed app.
function prepare() {
  const { root, work } = fixture()
  const files = reports(root, work, '--file', entry, '--symbol', 'tax')
  const result = json(files['impact.json'])
  verifyImpact(result)
  const detached = mkdtempSync(join(tmpdir(), 'depfox-offline-'))
  for (const name of ['impact.html', 'graph.html']) cpSync(files[name], join(detached, name))
  return { detached, result }
}

function click(browser, selector, label = '', index = 0) {
  return browser.act(
    ([css, part, i]) => {
      const buttons = [...globalThis.document.querySelectorAll(css)]
      const node = buttons.filter((b) => b.innerText.includes(part))[i]
      if (!node || node.disabled) throw new Error('Missing action ' + css + ' ' + part + ' ' + i)
      node.click()
    },
    [selector, label, index],
  )
}
function input(browser, value, css = '.search') {
  return browser.act(
    ([selector, text]) => {
      const field = globalThis.document.querySelector(selector)
      field.value = text
      field.dispatchEvent(new globalThis.Event(field.tagName === 'SELECT' ? 'change' : 'input'))
    },
    [css, value],
  )
}
async function text(browser, selector) {
  return browser.evaluate('document.querySelector(' + JSON.stringify(selector) + ').innerText')
}
async function count(browser, selector, n) {
  assert.equal(
    await browser.evaluate('document.querySelectorAll(' + JSON.stringify(selector) + ').length'),
    n,
    selector,
  )
}

async function inspectImpact(b, report) {
  const { result, detached } = report
  await b.open(join(detached, 'impact.html'))
  await inspectMounts(b)
  await click(b, '.bar summary')
  assert((await text(b, '.lineage')).includes(result.snapshotId))
  assert((await text(b, '.lineage')).includes(result.analysis.analyzer))
  assert((await text(b, '.lineage')).includes('incomplete'))
  await click(b, '.bar summary')
  const d = driver(b)
  await count(b, '.bar .tab,.evidence-toggle,.impact-details,.explorer,.impact', 0)
  assert(!/证据明细|依赖图/.test(await text(b, 'body')))
  await click(b, '.bar summary')
  assert((await text(b, '.lineage')).includes('1 个输入文件'))
  await click(b, '.bar summary')
  await d.click('#exceptions')
  assert((await text(b, '#drawer')).includes('unresolved-request'))
  assert((await text(b, '.warning')).includes(payload))
  await count(b, 'img', 0)
  await d.click('.dismiss')
  await input(b, '退款申请', '#search')
  await count(b, '#results button', 0)
  await input(b, '提交 订单', '#search')
  await count(b, '#results button', 1)
  await d.click('#reset')

  await compareDetails(b, d, result)
  await inspectRoute(b, d)
}

async function compareDetails(b, d, result) {
  // 选中第二个同 URL 挂载。聚焦上游后，另查组件与连线，不改变焦点、筛选或视口。
  await d.select('#route', '/checkout · ' + route + ':4')
  await d.select('#feat', '提交 订单')
  await d.click('.vertex.feature')
  await count(b, '#drawer:not([hidden])', 0)
  const pose = () => b.evaluate('document.querySelector("#world").style.transform')
  const initial = await pose()
  await d.move('.vertex.normal', 'Review')
  await new Promise((resolve) => globalThis.setTimeout(resolve, 240))
  await d.click('#tip .open-detail')
  await count(b, '.vertex.feature.hot', 1)
  await count(b, '.vertex.normal.inspecting', 1)
  assert((await text(b, '.inspector-intro')).includes('Review'))
  assert(!(await text(b, '.inspector-intro')).includes('Cart'))
  await d.move('path.pick', 'tax → 提交 订单')
  await new Promise((resolve) => globalThis.setTimeout(resolve, 240))
  await d.click('#tip .open-detail')
  await count(b, 'path.real.inspecting', 1)
  await count(b, '.vertex.feature.hot', 1)
  await count(b, '.vertex.match', 2)
  await count(b, '#drawer .proof', 2)
  const reference = result.featurePaths[0].path[1].via.id
  const detail = await text(b, '#drawer')
  for (const evidence of [
    '引用 #' + reference,
    'compute → total',
    '@shop/pricing',
    'packages/pricing/index.ts',
    'view.tsx:3',
    '转发 tax → compute',
  ])
    assert(detail.includes(evidence), evidence)
  await d.click('.dismiss')
  await count(b, '.inspecting', 0)
  await count(b, '.vertex.feature.hot', 1)
  assert.equal(await pose(), initial)
  await d.click('.inspect-shortcut')
  assert((await text(b, '#drawer')).includes('order.submit'))
  await d.click('.dismiss')
  await d.click('.vertex.feature')
  await count(b, '.vertex.hot', 0)
}

async function inspectRoute(b, d) {
  await d.select('#feat', '全部功能')
  await d.click('.vertex.route')
  await d.click('#focus-detail')
  await click(b, '#drawer summary', '起点与代表路径')
  await click(b, '#drawer summary', 'tax ·')
  assert((await text(b, '.trail-steps')).includes('Review'))
  assert(!(await text(b, '.trail-steps')).includes('Cart'))
  await d.click('.dismiss')
  await b.size(390, 844)
  await d.click('#focus-detail')
  assert(
    await b.evaluate(
      'document.documentElement.scrollWidth<=390 && document.querySelector("#drawer").getBoundingClientRect().bottom<=innerHeight+1',
    ),
  )
  await d.click('.dismiss')
  await b.size(1440, 960)
}

async function inspectMounts(b) {
  const d = driver(b)
  await d.wait()
  await count(b, '.vertex.route', 2)
  await count(b, '.vertex.feature', 1)
  await d.select('#feat', '提交 订单')
  await d.select('#route', '/checkout · ' + route + ':4')
  await count(b, '.vertex.match', 2)
  assert((await d.names()).includes('Review'))
  assert(!(await d.names()).includes('Cart'))
  await d.move('.vertex.feature')
  await new Promise((resolve) => globalThis.setTimeout(resolve, 250))
  const tip = await text(b, '#tip')
  assert(tip.includes('compute → total') && tip.includes('submit'), tip)
  await d.click('#reset')
}

async function inspectGraph(b, report) {
  await b.open(join(report.detached, 'graph.html'))
  await click(b, '.card', '@shop/pricing')
  assert((await text(b, '.panel')).includes('packages/pricing → packages/kiosk · 1'))
  await click(b, '.choice', '文件')
  await input(b, 'report & price.ts')
  assert((await text(b, '.panel')).includes('unresolved'))
  await count(b, 'img', 0)
  await click(b, '.choice', '业务事实')
  await input(b, 'order.submit')
  await count(b, '.card', 2)
  await input(b, '/checkout')
  await count(b, '.card', 2)
  await click(b, '.choice', '符号')
  await input(b, 'submit')
  await count(b, '.card', 2)
  await click(b, '.card', 'view.tsx')
  assert((await text(b, '.upstream')).includes('tax → submit'))
  for (const action of ['Cart', 'Review'])
    assert((await text(b, '.downstream')).includes('submit → ' + action))
  await click(b, '.upstream summary', '引用证据')
  await count(b, '.upstream .fold .link', 2)
  await input(b, 'left')
  await click(b, '.toolbar button', '展开一层')
  assert((await text(b, '.canvas')).includes('环或汇合'))
  // 第二层回到 left。不能在当前节点和自己之间画一条不存在的边。
  await count(b, '.canvas svg path', 2)
  await input(b, 'tax')
  assert((await text(b, '.panel')).includes('转发 tax → compute'))
  await click(b, '.choice', '诊断')
  await click(b, '.card', 'unresolved-request')
  assert((await text(b, '.warning')).includes(payload))
}

// 按首页的阅读顺序，从受影响页面走到促销页的别名与使用位置。
async function quickStart(b) {
  const { snapshot } = analyzeCommerce(cli)
  const files = writeDemoReports(snapshot, cli)
  await b.open(files.impact)
  const d = driver(b)
  await d.wait()
  assert.deepEqual(
    (await d.names()).filter((s) => s.startsWith('/')),
    ['/cart', '/checkout', '/orders', '/promotion'],
  )
  await d.click('button.extra', '/promotion')
  assert((await d.names()).includes('PromotionPage'))
  await d.click('.vertex', 'DiscountPreview')
  await d.move('path.pick', 'discountedTotal → DiscountPreview')
  await b.evaluate('new Promise(resolve => setTimeout(resolve, 240))')
  await d.click('#tip .open-detail')
  const proof = await text(b, '#drawer')
  for (const token of [
    'discountedTotal → previewPrice',
    'apps/merchant/app.tsx:2',
    'apps/merchant/app.tsx:5',
  ])
    assert(proof.includes(token), token)
  await b.open(files.graph)
  await click(b, '.choice', '符号')
  await input(b, 'OrderTotal')
  assert((await text(b, '.canvas')).includes('CheckoutPage'))
}

async function profile(b) {
  const work = mkdtempSync(join(tmpdir(), 'depfox-large-reports-'))
  const source = join(work, 'system')
  daily(source)
  cpSync(join(enterprise, 'operations'), source, {
    recursive: true,
    force: false,
    errorOnExist: true,
  })
  const files = reports(
    source,
    work,
    '--file',
    'packages/recovery/refund.ts',
    '--declaration',
    'refundPrincipal',
  )
  const result = json(files['impact.json'])
  assert.equal(result.pages.length, 9)
  const stats = { snapshotId: result.snapshotId }
  for (const name of ['impact.html', 'graph.html']) {
    const file = files[name]
    const openMs = await b.open(file)
    const heap = await b.send('Runtime.getHeapUsage')
    stats[name] = { bytes: statSync(file).size, openMs, jsHeapBytes: heap.usedSize }
  }
  await click(b, '.choice', '符号')
  assert((await text(b, '.list')).includes('19581 条记录'))
  await count(b, '.card', 25)
  const search = await input(b, 'refundPrincipal')
  await count(b, '.card', 1)
  assert((await text(b, '.panel')).includes('packages/recovery/refund.ts:11'))
  const expand = await click(b, '.toolbar button', '展开一层')
  assert((await text(b, '.toolbar')).includes('深度 2'))
  assert((await text(b, '.canvas')).includes('reserveBatch'))
  return {
    ...stats,
    searchMs: search.ms,
    expandMs: expand.ms,
    jsHeapAfterExpandBytes: (await b.send('Runtime.getHeapUsage')).usedSize,
    map: await verifyMap(b, source, work),
  }
}

const report = { started: new Date().toISOString(), cli, status: 'running' }
mkdirSync(reportRoot, { recursive: true })
function save() {
  writeFileSync(join(reportRoot, 'report-browser.json'), JSON.stringify(report, null, 2) + '\n')
}
save()
const example = prepare()
await offline(async (b) => {
  report.browser = (await b.send('Browser.getVersion')).product
  await inspectImpact(b, example)
  await inspectGraph(b, example)
  await verifyBranches(b)
  await quickStart(b)
  report.small = { snapshotId: example.result.snapshotId, passed: ['H01', 'H02', 'H03', 'H04'] }
  save()
  report.H05 = await profile(b)
})
report.status = 'passed'
save()
console.log(report)
