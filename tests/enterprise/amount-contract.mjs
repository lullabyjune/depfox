import assert from 'node:assert/strict'

const orders = 'apps/customer/orders.tsx'
const detail = 'packages/order/detail.ts'
const pricing = 'packages/order/pricing.ts'

// A declaration-level analyser may lose the member before price[field].
// Only accept locations carrying the amount towards that dynamic access.
const priceSites = [
  [pricing, 15, 'total: netAmount(gross), discount: campaignSaving(gross)'],
  [detail, 5, 'const quote = usePricing()'],
  [detail, 6, 'const { total: amount, ...credits } = quote'],
  [detail, 8, 'price: { ...credits, total: amount }'],
  [orders, 43, 'const { price } = useDetail()'],
  [orders, 44, 'price[field]'],
]

function explainsCustom(hit, origin) {
  if (origin.status !== 'incomplete' || hit.status !== 'incomplete') return false
  return priceSites.some(([file, line]) => {
    const matches = (d) => d.code === 'member-widened' && d.file === file && d.line === line
    return origin.diagnostics.some(matches) && hit.diagnostics.some(matches)
  })
}

// These are value-only edits. The contract for a conservative result and the
// stricter field-level result must be observable independently on every entry.
export function assessAmount(hit, { name, confirmed, potential, exclude }) {
  const missing = confirmed.filter((p) => !hit.pages.includes(p))
  const extras = hit.pages.filter((p) => !confirmed.includes(p) && !potential.includes(p))
  assert.deepEqual(missing, [], name + ' missed required pages')
  assert(!hit.pages.includes('/audit'), 'Same-file shadow crossed a declaration')
  assert(exclude.every((p) => !confirmed.includes(p) && !potential.includes(p)))
  assert.equal(hit.origins.length, 1)
  const [origin] = hit.origins
  assert.deepEqual(origin.pages, hit.pages)
  assert.deepEqual(potential, ['/custom'])
  const uncertain = potential.filter((p) => !hit.pages.includes(p) || !explainsCustom(hit, origin))
  return {
    name,
    pages: hit.pages,
    confirmed,
    potential,
    missing,
    extras,
    uncertain,
    status: hit.status,
    diagnostics: hit.diagnostics.map((d) => d.code),
  }
}

// Challenge the judge separately from live queries. The parent checks that
// the labelled source sites haven't drifted before starting the offline probe.
export function checkAmountControls(scenarios, readLine) {
  for (const [file, line, fragment] of priceSites)
    assert(readLine(file, line).includes(fragment), file + ' line ' + line)
  const warning = (file, line) => ({ file, line, code: 'member-widened' })
  const dynamic = warning(orders, 44)
  const cases = [
    ['dynamic-access', dynamic, dynamic, []],
    ['upstream-rest', warning(detail, 6), warning(detail, 6), []],
    ['shadowed-audit', warning(orders, 50), warning(orders, 50), ['/custom']],
    ['sibling-price', warning(orders, 37), warning(orders, 37), ['/custom']],
    ['unrelated-tenant', warning(detail, 7), warning(detail, 7), ['/custom']],
    ['different-sites', dynamic, warning(detail, 6), ['/custom']],
    ['origin-only', dynamic, undefined, ['/custom']],
    ['summary-only', undefined, dynamic, ['/custom']],
  ]
  const checked = []
  for (const scenario of scenarios) {
    const pages = [...scenario.confirmed, '/custom'].sort()
    const result = (d) => ({ pages, status: 'incomplete', diagnostics: d ? [d] : [] })
    for (const [id, origin, summary, expected] of cases) {
      const label = scenario.name + '/' + id
      const hit = { ...result(summary), origins: [result(origin)] }
      assert.deepEqual(assessAmount(hit, scenario).uncertain, expected, label)
      checked.push(label)
    }
  }
  return checked
}
