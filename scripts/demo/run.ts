import { writeFileSync } from 'node:fs'
import { analyzeCommerce, describeImpact, location, writeDemoReports } from './commerce.ts'
import { render } from './render.ts'

const demo = analyzeCommerce()
const { discount, shipping, implementation, publicEntry, uses, checkout } = demo

console.log('\nDepFox  /  Fox Market     同一份快照，六次离线查询')
console.log('快照保存在', demo.snapshot)
console.log('\n01  折扣变了，哪些页面要回归？  rates.ts:2')
console.log(describeImpact(discount))
console.log('\n02  同一个文件，只改运费呢？  rates.ts:6')
console.log(describeImpact(shipping))
console.log('\n03  改 PaymentButton 实现')
console.log(describeImpact(implementation))
console.log('\n04  只改公共出口 PayNow')
console.log(describeImpact(publicEntry))
console.log('\n05  谁在用 PaymentButton？')
for (const site of uses.direct) {
  console.log(`  <${site.local} />  ${site.ownerName}  ${location(site)}`)
}
for (const link of uses.forwards) console.log(`  转发   ${link.name}  ${location(link)}`)
for (const binding of uses.bindings) {
  if (!binding.used) console.log(`  仅导入 ${binding.local}  ${location(binding)}`)
}
console.log('\n06  /checkout 直接渲染了什么？')
for (const site of checkout.direct) {
  console.log(`  <${site.local} />  →  ${site.component?.name}  ${location(site)}`)
}

function writeOutput() {
  if (process.argv.includes('--render')) {
    writeFileSync('docs/commerce.svg', render(demo))
    console.log('\n已生成 docs/commerce.svg')
    return
  }
  const reports = writeDemoReports(demo.snapshot)
  console.log('\n在浏览器打开影响报告，展开 /promotion，查看 DiscountPreview 的调用。')
  console.log('影响报告', reports.impact)
  console.log('完整依赖图', reports.graph)
}

writeOutput()
