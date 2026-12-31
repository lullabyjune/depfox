import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { offline } from './report-chromium.mjs'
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
  await click(b, '.bar summary')
  assert((await text(b, '.lineage')).includes(result.snapshotId))
  assert((await text(b, '.lineage')).includes(result.analysis.analyzer))
  await click(b, '.bar summary')
  assert((await text(b, '.section')).includes('incomplete'))
  assert((await text(b, '.impact > .fold')).includes('1 个输入文件'))
  await input(b, '提交 订单')
  await count(b, '.list .card', 1)
  await input(b, '退款申请')
  await count(b, '.list .card', 0)
  await input(b, '')
  await input(b, 'zero', '.filter')
  await count(b, '.list .card', 0)
  await input(b, 'matched', '.filter')
  await click(b, '.choice', '页面')
  await input(b, '/checkout')
  await count(b, '.list .card', 2)
  await click(b, '.list .card', route + ':4')
  assert((await text(b, '.steps')).includes('Review'))
  assert(!(await text(b, '.steps')).includes('Cart'))
  await input(b, '')
  await click(b, '.choice', '起点')
  await count(b, '.panel .detail > .paged > .fold', 3)
  await click(b, '.panel summary', route + ':3')
  assert((await text(b, '.panel')).includes('Cart'))
  await input(b, '', '.filter')
  await click(b, '.choice', '诊断')
  await click(b, '.list .card', 'unresolved-request')
  assert((await text(b, '.warning')).includes(payload))
  await count(b, 'img', 0)
  await click(b, '.choice', '功能')
  const reference = result.featurePaths[0].path[1].via.id
  await click(b, '.via .link', '#' + reference)
  const details = await text(b, '.proof')
  for (const evidence of [
    '引用 #' + reference,
    'compute → total',
    '@shop/pricing',
    'packages/pricing/index.ts',
    'view.tsx:3',
  ])
    assert(details.includes(evidence), evidence)
  assert((await text(b, '.upstream')).includes('当前路径'))
  await count(b, '.canvas svg path.active', 3)
  await click(b, '.bar .tab', '影响报告')
  assert((await text(b, '.detail')).includes('order.submit'))
  await b.size(390, 844)
  assert(await b.evaluate('document.documentElement.scrollWidth<=390'))
  await b.size(1440, 960)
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
  report.small = { snapshotId: example.result.snapshotId, passed: ['H01', 'H02', 'H03', 'H04'] }
  save()
  report.H05 = await profile(b)
})
report.status = 'passed'
save()
console.log(report)
