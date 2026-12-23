import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { location, rates, root, type Commerce } from './commerce.ts'

type Choice = { label: string; detail: string; result: Commerce['discount'] }

const orange = '#ff995a'
const green = '#61e6b6'
const muted = '#97aac2'
const white = '#f1f5ff'

function text(x: number, y: number, value: string, color = white, size = 18, style = '') {
  const safe = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" class="${style}">${safe}</text>`
}

function choiceCard(item: Choice, selected: boolean, y: number) {
  const stroke = selected ? orange : '#334257'
  return `<g transform="translate(38 ${y})">
  <rect width="392" height="86" rx="12" fill="${selected ? '#322520' : '#172436'}" stroke="${stroke}"/>
  ${text(20, 35, item.label, selected ? orange : muted, 21, 'bold')}
  ${text(20, 63, item.detail, selected ? white : muted, 16)}
</g>`
}

// Compare the two real result sets. Grey means the other query reached this route.
function routeMap(current: Choice, other: Choice, fromY: number) {
  const pages = [...new Set([...current.result.pages, ...other.result.pages])].sort()
  const mounts = [...current.result.paths, ...other.result.paths]
  return pages
    .map((page, i) => {
      const y = 256 + (i - (pages.length - 1) / 2) * 48
      const hit = current.result.pages.includes(page)
      const app = mounts.find((p) => p.mount.data.path === page)!.mount.file.split('/')[1]!
      const line = `<path class="link" d="M430 ${fromY} C510 ${fromY} 510 ${y} 596 ${y}" fill="none" stroke="url(#signal)" stroke-width="2.5"/>`
      return `${hit ? line : ''}
    <rect x="596" y="${y - 19}" width="366" height="38" rx="9" fill="${hit ? '#113331' : '#162233'}"/>
    <circle cx="616" cy="${y}" r="4" fill="${hit ? green : '#51647c'}"/>
    ${text(634, y + 6, page, hit ? green : muted, 19, 'bold')}
    ${text(824, y + 6, app, hit ? white : muted, 16)}`
    })
    .join('\n')
}

function compare(title: string, file: string, choices: [Choice, Choice], selected: 0 | 1) {
  const item = choices[selected]
  const result = item.result
  const apps = new Set(result.paths.map((p) => p.mount.file.split('/')[1]))
  const { path, mount } = result.paths[0]!
  const chain = path.map((step) => step.symbol.name).join(' → ')
  return `${text(38, 90, title, white, 27, 'heading')}
  ${text(38, 128, file, muted, 16)}
  ${text(596, 128, `${apps.size} 个应用   /   ${result.pages.length} 个回归候选`, green, 17, 'ui')}
  ${choiceCard(choices[0], selected === 0, 158)}
  ${choiceCard(choices[1], selected === 1, 268)}
${routeMap(item, choices[1 - selected]!, 201 + 110 * selected)}
  ${text(38, 426, 'TRACE', orange, 16, 'bold')}
  ${text(128, 426, chain + ' → ' + mount.data.path)}`
}

function evidence(demo: Commerce) {
  const { uses, checkout } = demo
  const rows = [...uses.direct, ...uses.bindings.filter((b) => !b.used)]
  const left = rows.map((row, i) => {
    const direct = 'ownerName' in row
    const label = direct ? `<${row.local} />` : `${row.local}   ·   仅导入`
    return (
      text(38, 187 + 70 * i, label, direct ? orange : muted, 20, 'bold') +
      text(38, 212 + 70 * i, location(row), muted, 16)
    )
  })
  const right = checkout.direct.map(
    (site, i) =>
      text(538, 187 + 70 * i, `<${site.local} /> → ${site.component!.name}`, green, 20, 'bold') +
      text(538, 212 + 70 * i, location(site), muted, 16),
  )
  return `${text(38, 90, '结算页的 Submit，原来就是 PaymentButton', white, 27, 'heading')}
  <path d="M492 125V355" stroke="#334257"/>
  ${text(38, 138, 'refs   /   PaymentButton')}
  ${text(538, 138, 'components   /   /checkout')}
  ${left.join('\n')}
  ${right.join('\n')}
  ${text(38, 426, 'OFFLINE', orange, 16, 'bold')}
  ${text(140, 426, '同一份 graph.json，换个方向继续查，无需读取业务源码。', white, 18, 'ui')}`
}

function scenes(demo: Commerce) {
  // Source excerpts are captions for the illustration only. All hits come from the CLI.
  const lines = readFileSync(join(root, rates), 'utf8').split(/\r?\n/)
  const pricing: [Choice, Choice] = [
    { label: '02  discountedTotal', detail: lines[1]!.trim(), result: demo.discount },
    { label: '06  shippingFee', detail: lines[5]!.trim(), result: demo.shipping },
  ]
  const payment: [Choice, Choice] = [
    { label: 'PaymentButton', detail: 'PaymentButton.tsx  ·  实现', result: demo.implementation },
    { label: 'PayNow', detail: 'index.ts  ·  公共导出', result: demo.publicEntry },
  ]
  return [
    compare('改一行折扣计算，哪些页面要回归？', rates, pricing, 0),
    compare('同一个文件，只改运费呢？', rates, pricing, 1),
    compare('改支付按钮的实现，结算页和退款页都要查', 'packages/payments/', payment, 0),
    compare('只改 PayNow 出口，为什么只剩结算页？', 'packages/payments/', payment, 1),
    evidence(demo),
  ]
}

export function render(demo: Commerce) {
  const frames = scenes(demo)
  const seconds = 4
  const slides = frames.map(
    (frame, i) => `<g class="scene" style="animation-delay:${i * seconds}s">
  ${text(885, 36, `0${i + 1} / 0${frames.length}`, muted, 16)}
  ${frame}
</g>`,
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 460" width="1000" height="460" lang="zh-CN">
<title>DepFox · Fox Market</title>
<desc>折扣与运费、组件实现与公共出口的影响范围对照，以及离线引用查询。</desc>
<!-- Generated by pnpm demo:render -->
<defs>
  <linearGradient id="signal"><stop stop-color="${orange}"/><stop offset="1" stop-color="${green}"/></linearGradient>
</defs>
<style>
  text { font-family: Consolas, 'Liberation Mono', monospace }
  .ui,.heading { font-family: system-ui, 'Microsoft YaHei', sans-serif }
  .bold,.heading { font-weight: 700 }
  .scene { opacity: 0 }
  .scene:first-of-type { opacity: 1 }
  @media (prefers-reduced-motion: no-preference) {
    .scene { animation: show ${seconds * frames.length}s step-end infinite }
    @keyframes show { 0% {opacity:1} ${100 / frames.length}%,100% {opacity:0} }
  }
</style>
<rect width="1000" height="460" rx="18" fill="#0c1524"/>
<path d="M38 15L48 20H58L68 15L65 32L53 41L41 32Z" fill="${orange}"/>
<path d="M40 25L49 29L53 35L57 29L66 25L65 32L53 41L41 32Z" fill="#ffebdb"/>
<path d="M49 34H57L53 38Z" fill="#0c1524"/>
${text(80, 36, 'DepFox', white, 22, 'bold')}
${text(189, 35, '/   FOX MARKET', muted, 16)}
${text(612, 35, '●  graph.json   ·   OFFLINE', green, 15)}
<path d="M38 390H962" stroke="#28384f"/>
${slides.join('\n')}
</svg>
`
}
