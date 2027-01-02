import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { invoke, read, dist } from './report-fixture.mjs'
import { driver } from './map-driver.mjs'

// Manually traced through the business declarations and route registrations.
// A feature is a valid filter only if it lies on a path to that exact mount.
const gold = {
  核算赔付: [
    '/finance/reconcile',
    '/finance/escalations',
    '/ops/queue',
    '/refund/case',
    '/ops/review',
  ],
  复核决策: ['/ops/review'],
  退款明细: ['/refund/case', '/ops/review'],
  批量退款预留: ['/ops/batch'],
  退税核算: ['/finance/tax'],
  退款差异核对: ['/ledger/refund'],
  返利计提: ['/ledger/reserve'],
  到岸成本核算: ['/ledger/carrier'],
  拒付风险核算: ['/ledger/chargeback'],
}

async function overview({ stage, count, move, ev, click, names, select }) {
  const start = await stage('overview', 0)
  assert.equal(await count('.vertex.route'), 30)
  assert.equal(await count('.impact-map select'), 2)
  assert.equal(await count('.vertex.feature'), 9)
  assert.ok(await count('.risk'))
  await move('.pick', 'workflow/index.js → refundPrincipal')
  await delay(225)
  assert.ok(await ev('globalThis.document.querySelector("#tip").hidden'))
  assert.equal(await count('.vertex.end'), 2)
  await click('.pick', 'workflow/index.js → refundPrincipal')
  await stage('overview-inline', 1)
  assert.equal(await count('.vertex.route'), 30)
  await click('.vertex.block')
  await stage('overview-fan', 2)
  assert.equal(await count('.vertex.route'), 30)
  await click('.cap.leaf')
  await click('.cap.leaf')
  assert.deepEqual(await names(), start)
  await select('#feat', '核算赔付')
  assert.equal(await count('.vertex.route'), 5)
  assert.ok((await names()).includes('/ops/review'))
  assert.ok(!(await names()).includes('/ops/dispatch'))
  await select('#route', '/ops/dispatch')
  assert.equal(await count('.vertex'), 0)
  assert.ok(await ev('!globalThis.document.querySelector("#notice").hidden'))
  await select('#route', '/ops/review')
  await stage('intersect', 0)
  assert.equal(await count('.vertex.match'), 2)
  await click('.vertex.feature', '核算赔付')
  assert.equal(await count('.vertex.hot'), 1)
  assert.equal(await count('.vertex.match'), 2)
  await click('#clear')
  await click('#reset')
}
async function nesting({ stage, select, click, zoom, names, count, ev }) {
  await select('#route', '/refund/quote')
  const before = await stage('before', 0)
  const initial = await zoom()
  await click('.extra')
  await stage('inline', 1)
  assert.ok((await names()).length > before.length)
  assert.ok((await zoom()) < initial)
  await click('.cap.leaf')
  assert.deepEqual(await names(), before)
  assert.equal(await zoom(), initial)
  await click('.vertex.block')
  const first = await stage('level1', 1)
  await click('.vertex.group', 'submit016')
  const second = await stage('level2', 2)
  await click('.vertex.cycle')
  await stage('level3', 3)
  assert.ok(await count('path.back'))
  assert.equal(await count('.vertex.match.route'), 1)

  await click('.cap.leaf.cyclic')
  assert.deepEqual(await stage('back2', 2), second)
  await click('.cap.leaf')
  assert.deepEqual(await stage('back1', 1), first)
  await click('.cap.leaf')
  assert.deepEqual(await stage('back0', 0), before)
  await click('.vertex.block')
  await click('.vertex.group', 'submit016')
  await click('.vertex.cycle')
  await click('.cap.ancestor', 'submit016')
  assert.deepEqual(await stage('ancestor', 1), first)
  await click('.vertex.group', 'submit000')
  await click('.vertex.group', 'submit016')
  await stage('siblings', 3)
  assert.ok(
    await ev(
      '[...globalThis.document.querySelectorAll("path.pick")].some(p=>p.ariaLabel.includes("32 个声明 → 32 个声明"))',
    ),
  )
  await click('.cap.leaf', 'submit000')
  assert.deepEqual(await stage('sibling-retained', 2), second)
  await click('.cap.ancestor', '128')
}
async function symbolList({ run, ev, click, move, count, stage }) {
  await run(() => {
    const s = globalThis.document.querySelector('#search')
    s.value = 'submit047'
    s.dispatchEvent(new globalThis.Event('input'))
  })
  await click('#results button', 'submit047')
  assert.equal(
    await ev('globalThis.document.querySelector(".vertex.found b").innerText'),
    'submit047',
  )
  await click('#fit')
  await stage('locate', 2)
  await move('.vertex.found')
  await delay(220)
  assert.match(await ev('globalThis.document.querySelector("#tip").innerText'), /导入[\s\S]*导出/)
  await click('#tip .open-detail')
  assert.equal(await count('#lookup'), 1)
  await run(() => {
    const input = globalThis.document.querySelector('#lookup')
    input.value = 'submit047'
    input.dispatchEvent(new globalThis.Event('input'))
  })
  assert.match(await ev('document.querySelector(".detail-results").innerText'), /submit047/)
  assert(!(await ev('document.querySelector(".detail-results").innerText')).includes('submit048'))
  await click('#drawer .dismiss')
  assert.equal(await count('.cap'), 2)
  await click('#reset')
}
async function evidence({ ev, click, move, count, stage, select, zoom }) {
  await select('#route', '/ops/dispatch')
  await stage('dispatch', 0)
  const zoomBefore = await zoom()
  await click('button.extra')
  await stage('members', 1)
  assert.ok((await zoom()) < zoomBefore)
  const edge = 'submitters → quoteFreight'
  await move('path.pick', edge)
  await delay(225)
  const evidence = await ev('globalThis.document.querySelector("#tip").innerText')
  assert.match(evidence, /成员读取 × 2 · L133/)
  assert.match(evidence, /成员范围无法精确确定/)
  await click('path.pick', edge)
  assert.equal(await count('path.real.hot'), 1)
  assert.equal(await count('.vertex.hot'), 2)
  assert.equal(await count('.vertex.route.match'), 1)
  await click('#clear')
  await click('#plus')
  const manualZoom = await zoom()
  await click('path.pick', edge)
  const original = await ev('document.querySelector("#world").style.transform')
  await click('#focus-detail')
  assert.equal(await count('#drawer .proof'), 2)
  assert.equal(await count('path.real.hot.inspecting'), 1)
  await click('#drawer .dismiss')
  assert.equal(await ev('document.querySelector("#world").style.transform'), original)
  assert.equal(await count('path.real.hot'), 1)
  await click('#clear')
  await click('.vertex.block')
  await click('.cap.leaf', '128')
  assert.equal(await zoom(), manualZoom)
  await click('#fit')
  await click('.cap.leaf')
  await stage('dispatch-fold', 0)
  await click('#reset')
}
async function keyboard(b, { click, count, select, ev, wait }) {
  const press = async (key) => {
    for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key })
    await wait()
  }
  await select('#route', '/ops/dispatch')
  await click('button.extra')
  await click('.vertex.normal', 'submitters')
  await press('i')
  assert.match(await ev('document.querySelector("#drawer").innerText'), /节点详情[\s\S]*submitters/)
  await press('Escape')
  assert.equal(await count('#drawer:not([hidden])'), 0)
  assert.equal(await count('.vertex.hot'), 1)
  assert.equal(await count('.cap'), 1)
  await ev('document.querySelector(\'path.pick[aria-label*="submitters → quoteFreight"]\').focus()')
  await press('i')
  assert.equal(await count('#drawer .proof'), 2)
  assert.equal(await count('.vertex.hot'), 1)
  await click('.cap.leaf')
  assert.equal(await count('#drawer:not([hidden]),.inspecting,.vertex.hot'), 0)
  await click('#reset')
}

async function touch(b, { run, count, ev, select, wait }) {
  const tap = async (selector) => {
    const point = await run((q) => {
      const r = globalThis.document.querySelector(q).getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, selector)
    await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await wait()
  }
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  await select('#route', '/ops/dispatch')
  await tap('.vertex.route')
  assert.equal(await count('.vertex.route.hot'), 1)
  assert.equal(await count('#tip:not([hidden]),#drawer:not([hidden])'), 0)
  await tap('#focus-detail')
  assert.match(await ev('document.querySelector("#drawer").innerText'), /DispatchPage/)
  await tap('#drawer .dismiss')
  assert.equal(await count('#drawer:not([hidden])'), 0)
  assert.equal(await count('.vertex.route.hot'), 1)
  await tap('#reset')
  await b.send('Emulation.setTouchEmulationEnabled', { enabled: false })
}

async function coverage({ run }) {
  const matrix = await run((gold) => {
    const feat = globalThis.document.getElementById('feat'),
      route = globalThis.document.getElementById('route')
    const choose = (el, o) => {
      el.value = o.value
      el.dispatchEvent(new globalThis.Event('change'))
    }
    const names = (q) => Array.from(globalThis.document.querySelectorAll(q), (n) => n.textContent)
    const errors = []
    let checked = 0,
      matched = 0
    for (const a of [...feat.options].slice(1)) {
      choose(feat, a)
      for (const b of [...route.options].slice(1)) {
        choose(route, b)
        const ok = gold[a.text].includes(b.text)
        checked++
        if (ok) matched++
        const empty = !globalThis.document.querySelector('#notice').hidden
        const picked =
          names('.vertex.route.match b').join() === b.text &&
          names('.vertex.feature.match b').join() === a.text
        if (
          ok === empty ||
          picked !== ok ||
          names('.vertex.route b').length !== Number(ok) ||
          (!ok && globalThis.document.querySelector('.vertex'))
        )
          errors.push([a.text, b.text])
      }
    }
    return { checked, matched, errors }
  }, gold)
  assert.deepEqual(matrix, { checked: 270, matched: 14, errors: [] })

  return matrix
}

export async function verifyMap(b, source, work) {
  const file = join(work, 'map-snapshot.json')
  invoke(source, 'snapshot', '--root', source, '-o', file)
  const { parse } = await dist('index')
  const { impactForReport, impact } = await dist('consumers/impact')
  const { graph } = await dist('consumers/graph')
  const { renderImpactHtml } = await dist('renderers')
  const reader = parse(read(file))
  const selectors = [
    { file: 'packages/recovery/refund.ts', name: 'refundPrincipal' },
    { file: 'packages/carriage/pickup.ts', name: 'returnFreight' },
    { file: 'packages/recovery/escalate.ts', name: 'escalate' },
    { file: 'packages/workflow/index.js' },
  ]
  const hit = impactForReport(reader, { selectors })
  const { propagation, ...plain } = hit
  assert.deepEqual(plain, impact(reader, selectors))
  assert.equal(propagation.roots.length, 4)
  const html = join(work, 'enterprise.html')
  writeFileSync(html, renderImpactHtml(hit, graph(reader)))
  await b.size(1456, 944)
  await b.open(html)
  const d = driver(b)
  await d.wait()
  await overview(d)
  await nesting(d)
  await symbolList(d)
  await evidence(d)
  await keyboard(b, d)
  await b.size(390, 844)
  await delay(320)
  await d.wait()
  await d.stage('mobile', 0)
  assert.equal(await d.count('.vertex.route'), 30)
  assert.ok(await d.ev('document.documentElement.scrollWidth<=innerWidth'))
  await touch(b, d)
  await b.size(1456, 944)
  await delay(320)
  await d.wait()
  return { snapshotId: hit.snapshotId, stages: d.stages, matrix: await coverage(d) }
}
