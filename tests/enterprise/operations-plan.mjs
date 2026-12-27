import assert from 'node:assert/strict'
import { join } from 'node:path'
import { exact } from '../corpus/plan.mjs'
import { distribution } from '../corpus/relations.mjs'
import { fixture, read } from './project.mjs'
import { transformations } from './transformations.mjs'

// A lost origin or an unregistered transformation must fail before execution.
const groups = {
  refund: [
    'refundPrincipal',
    'reserveBatch',
    'taxCredit',
    'legacyCeiling',
    'manualOverride',
    'salesBridge',
  ],
  pickup: ['returnFreight', 'coveredPickup', 'freightBridge'],
  approvals: ['approvalTier', 'carrierAppeal', 'escalate', 'claimBudget'],
  state: [
    'useClaimLedger',
    'useRefundCase',
    'useDecision',
    'reduceReview',
    'selectActions',
    'ReviewProvider',
    'withReviewDesk',
    'ReviewPanel',
  ],
  render: ['customerBadge', 'merchantBadge', 'Money', 'RenderAmount'],
}
const variants = {
  preserve: [
    'rename-local',
    'transparent-barrel',
    'same-binding-diamond',
    'shadow-parameter',
    'import-order',
  ],
  change: [
    'new-consumer',
    'remove-consumer',
    'exchange-consumers',
    'lose-diamond-arm',
    'switch-badge',
    'repeat-jsx',
    'activate-legacy',
    'review-reuse',
    'archive-import',
    'period-correction',
    'same-cycle-binding',
  ],
  gap: ['local-memo', 'jsx-member'],
}
const screens = [
  '/refund/quote',
  '/refund/case',
  '/refund/receipt',
  '/refund/pickup',
  '/refund/help',
  '/ops/queue',
  '/ops/dispatch',
  '/ops/review',
  '/ops/batch',
  '/ops/archive',
  '/finance/reconcile',
  '/finance/carriers',
  '/finance/tax',
  '/finance/escalations',
  '/finance/history',
  '/ledger/refund',
  '/ledger/reserve',
  '/ledger/carrier',
  '/ledger/chargeback',
]
const daily = read(join(fixture, 'expected.json'))
const lanes = daily.declaration.lanes
const contracts = Array.from({ length: 128 }, (_, i) => i)
const flowId = (domain, n) => domain + '/' + String(n).padStart(3, '0')
// The two domains in each lane share a cycle in every block of 16. Both
// descending chains reach all earlier blocks, never a later one.
export function workflows(g) {
  const flows = {}
  for (const { packages, consumers } of lanes) {
    let current = consumers
    if (packages.includes('sales')) current = [...g.queries.salesBridge.pages, '/claims']
    if (packages.includes('freight')) current = [...g.queries.freightBridge.pages, '/insurance']
    for (const domain of packages)
      for (const i of contracts) {
        const extra = Object.entries(g.periods).filter(([, rules]) =>
          packages.some(
            (pkg) => Object.hasOwn(rules, pkg) && Math.floor(i / 16) <= Math.floor(rules[pkg] / 16),
          ),
        )
        flows[flowId(domain, i)] = {
          pages: [...current, ...extra.map(([p]) => p)].sort(),
          packages,
        }
      }
  }
  assert.equal(Object.keys(flows).length, 1024)
  return flows
}
const ids = Object.values(groups).flat()
export const planned = [
  'mounts',
  'periods',
  ...lanes.flatMap((l) => l.packages.flatMap((p) => contracts.map((n) => 'flow:' + flowId(p, n)))),
  ...ids.map((k) => 'impact:' + k),
  ...ids.map((k) => 'refs:' + k),
  ...ids.flatMap((a) => ids.map((b) => 'pair:' + a + '+' + b)),
  ...screens.map((url) => 'jsx:' + url),
  'batch:forward',
  'batch:reverse',
  'batch:repeat',
]

export function contract() {
  const g = read(join(fixture, 'operations.expected.json'))
  exact(screens, Object.keys(g.routes), 'routes')
  exact(screens, Object.keys(g.components), 'components')
  exact(ids, Object.keys(g.queries), 'origins')
  g.routes = { ...daily.routes, ...g.routes }
  g.gaps = []
  for (const q of Object.values(g.queries)) {
    assert(Array.isArray(q.uses) && q.reason && q.pages.every((p) => g.routes[p]))
    assert.equal(new Set(q.pages).size, q.pages.length)
  }
  return g
}

export function plan(g) {
  exact(
    Object.values(variants).flat(),
    transformations.map((t) => t.id),
    'transformations',
  )
  for (const t of transformations) assert(variants[t.kind].includes(t.id) && t.reason, t.id)
  const sets = ids.map((k) => new Set(g.queries[k].pages))
  const pairs = distribution()
  for (const [i, a] of sets.entries()) for (const b of sets.slice(i + 1)) pairs.add(a, b)
  assert(Object.values(pairs.counts).every((count) => count > 0))
  const capabilities = read('tests/corpus/capabilities.json').map((r) => r.id)
  const evidence = {
    'impact.attribution': ['pair:', 'batch:'],
    'impact.evidence': ['impact:', 'pair:', 'flow:'],
    'impact.precision': ['flow:'],
    'refs.origins': ['refs:'],
    'components.direct': ['jsx:'],
    'routes.mount': ['mounts', 'jsx:'],
    'core.occurrences': ['refs:Money', 'jsx:/refund/quote', 'periods'],
    'language.spaces': ['refs:manualOverride', 'impact:manualOverride'],
    'resolve.workspace': ['impact:salesBridge', 'impact:freightBridge'],
    'esm.forward': ['refs:refundPrincipal'],
    'diagnostics.complete': ['mounts'],
  }
  const mapping = {}
  for (const [name, prefixes] of Object.entries(evidence)) {
    assert(capabilities.includes(name), name)
    mapping[name] = planned.filter((id) => prefixes.some((prefix) => id.startsWith(prefix)))
    assert(mapping[name].length)
  }
  exact(planned, [...new Set(Object.values(mapping).flat())], 'operations mapping')
  const buckets = new Map()
  for (const { pages } of Object.values(workflows(g))) {
    const key = JSON.stringify(pages)
    buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }
  const groupsByPages = [...buckets].map(([key, n]) => ({ pages: new Set(JSON.parse(key)), n }))
  let partial = 0
  for (const [i, a] of groupsByPages.entries())
    for (const b of groupsByPages.slice(i + 1)) {
      const both = [...a.pages].filter((p) => b.pages.has(p)).length
      if (both > 0 && both < Math.min(a.pages.size, b.pages.size)) partial += a.n * b.n
    }
  assert(partial > 0)
  return {
    workflows: { distinct: buckets.size, partial },
    groups,
    variants,
    checks: planned.length,
    orderedPairs: ids.length ** 2,
    distinctPageSets: new Set(sets.map((s) => JSON.stringify([...s].sort()))).size,
    unorderedPairs: pairs.counts,
    mapping,
  }
}
