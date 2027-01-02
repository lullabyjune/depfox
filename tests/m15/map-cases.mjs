import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { invoke } from './report-fixture.mjs'
import { driver } from './map-driver.mjs'

// 两个页面使用同一实现。只有 /pay 经 index → public 转发。/pay 还有一条
// 绕过计价功能的直达路径，按功能筛选时必须排除这条旁路。
const inputs = {
  'depfox.config.json': '{"features":true,"routes":true}',
  'price.ts': 'export const total = () => 20\nexport const unused = 2',
  'api.ts': "export { total as compute } from './price'",
  'index.ts': "export * from './api'",
  'use.ts': `import { compute as net } from './index'
import { total } from './price'
export const tax = () => net()
export const rebate = () => net()
/** @feat pay.quote 付款计价 */
export const quote = () => tax() + rebate()
export const bypass = () => net()
export const audit = () => total()`,
  'routes.tsx': `import { quote, bypass, audit } from './use'
const Pay = () => <p>{quote() + bypass()}</p>
const Audit = () => <p>{audit()}</p>
export const routes = <>
  <Route path="/pay" element={<Pay/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>`,
  'standalone.ts': `export const draft = 1
/** @feat draft.save 保存草稿 */
export const save = () => draft`,
  // 代码生成器可以把多个标注或挂载放在同一行。只有 left → A、right → B 成立。
  'compact.tsx': `export const amount = 1
/** @feat submit 提交 */ export const left = () => amount; /** @feat submit 提交 */ export const right = () => amount;
const A = () => <p>{left()}</p>
const B = () => <p>{right()}</p>
export const routes = <><Route path="/order" element={<A/>}/><Route path="/order" element={<B/>}/></>`,
}

function generate() {
  const work = mkdtempSync(join(tmpdir(), 'depfox-branches-'))
  const root = join(work, 'project')
  mkdirSync(root)
  for (const [file, source] of Object.entries(inputs)) writeFileSync(join(root, file), source)
  const snapshot = join(work, 'graph.json')
  invoke(root, 'snapshot', '--root', root, '-o', snapshot)
  return (file, mode, name) => {
    const html = join(work, name + '.html')
    invoke(
      work,
      'consume',
      'impact',
      '--snapshot',
      snapshot,
      '--file',
      file,
      mode,
      name,
      '--format',
      'html',
      '-o',
      html,
    )
    return html
  }
}

export async function verifyBranches(b) {
  const report = generate()
  const d = driver(b)
  await b.open(report('api.ts', '--export', 'compute'))
  await d.wait()
  assert.equal(await d.count('.vertex.route'), 1)
  assert.ok((await d.names()).includes('/pay'))
  await d.select('#route', '/pay')
  const all = await d.names()
  assert.ok(all.includes('付款计价'))
  assert.ok(all.includes('bypass'))
  await d.select('#feat', '付款计价')
  const selected = await d.names()
  assert(!selected.includes('bypass'))
  assert(!selected.includes('audit'))
  for (const name of ['tax', 'rebate']) assert(selected.includes(name), name)
  await d.move('.vertex.normal', 'tax')
  await b.evaluate('new Promise(resolve=>setTimeout(resolve,240))')
  const tip = await d.ev('document.querySelector("#tip").innerText')
  assert.match(tip, /compute → net/)
  assert(!tip.includes('./price'), tip)

  await b.open(report('price.ts', '--declaration', 'total'))
  await d.wait()
  assert.equal(await d.count('.vertex.route'), 2)
  assert((await d.names()).includes('/audit'))
  await b.open(report('standalone.ts', '--declaration', 'draft'))
  await d.wait()
  assert.equal(await d.count('.vertex.route'), 0)
  assert((await d.names()).includes('保存草稿'))
  await b.open(report('price.ts', '--declaration', 'unused'))
  assert.equal(await d.count('.impact-map'), 0)
  assert.equal(await d.count('.summary-only'), 1)
  assert.match(
    await d.ev('document.querySelector(".summary-only").innerText'),
    /没有命中已确认的功能或页面/,
  )
  assert.equal(await d.count('.bar .tab,.explorer'), 0)

  await b.open(report('compact.tsx', '--declaration', 'amount'))
  await d.wait()
  assert.equal(await d.count('#feat option'), 3)
  assert.equal(await d.count('#route option'), 3)
  for (const [action, page] of [
    ['left', 'A'],
    ['right', 'B'],
  ]) {
    await d.select('#feat', '提交 · compact.tsx:2 · ' + action)
    for (const component of ['A', 'B']) {
      await d.select('#route', '/order · compact.tsx:5 · ' + component)
      assert.equal(await d.count('.vertex.match'), component === page ? 2 : 0)
      assert.equal(await d.count('.vertex.route'), component === page ? 1 : 0)
    }
  }
}
