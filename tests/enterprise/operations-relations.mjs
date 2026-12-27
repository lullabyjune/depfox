// These contracts do not import the transformations or their edited gold.
// Check the exact new lines against the original *file*, then the precise
// observable difference against the independently certified original result.
import assert from 'node:assert/strict'
import { cpSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { edit } from './fixture-edits.mjs'

const customer = 'apps/customer/aftercare.tsx'
const merchant = 'apps/merchant/operations.tsx'
const legacy = 'packages/legacy-returns/'
const barrel = legacy + 'returns.ts'
const pickup = 'packages/carriage/pickup.ts'
const desk = 'packages/case-ui/desk.tsx'
const ledger = 'apps/admin/period-close.tsx'

// Line numbers are for the original, so a replacement may also insert lines.
const sources = {
  'rename-local': [
    customer,
    {
      4: "import { refundPrincipal as eligibleRefund, legacyCeiling } from '@ops/recovery'",
      12: '  const principal = eligibleRefund(order)',
    },
  ],
  'transparent-barrel': [
    barrel,
    { 1: "export * from './compat'" },
    {
      [legacy + 'compat.ts']: "export * from './pricing'\n",
    },
  ],
  'same-binding-diamond': [
    barrel,
    { 1: "export * from './pricing'\nexport * from './second'" },
    {
      [legacy + 'second.ts']: "export { creditNoteAmount } from './pricing'\n",
    },
  ],
  'shadow-parameter': [
    customer,
    {
      46: '  return <p>Keep the receipt for {((refund: number) => refund * 2)(15)} days.</p>',
    },
  ],
  'import-order': [
    customer,
    {
      5: "import { creditNoteAmount } from '@ops/legacy-returns'",
      6: "import { returnFreight } from '@ops/carriage'",
    },
  ],
  'new-consumer': [
    customer,
    {
      46: '  return <p>Keep the receipt. Refund limit {refund(useTenant())}.</p>',
    },
  ],
  'remove-consumer': [
    customer,
    {
      42: '  return <output>{order.year}-{order.contract}: {order.amount}</output>',
    },
  ],
  'exchange-consumers': [
    customer,
    {
      12: '  const principal = returnFreight(order)',
      23: '  const fee = refund(order)',
    },
  ],
  'lose-diamond-arm': [pickup, { 14: '  const freight = Math.floor(order.amount / 25)' }],
  'switch-badge': [
    customer,
    {
      8: "import { CustomerBadge, MerchantBadge } from '@ops/case-ui'",
      15: '      <MerchantBadge exposure={principal} />',
    },
  ],
  'repeat-jsx': [
    customer,
    {
      16: '      <p>Refund <AmountCell cents={principal} /><AmountCell cents={principal} /> of <AmountCell cents={order.amount} /></p>',
    },
  ],
  'activate-legacy': [
    customer,
    {
      12: '  const principal = Math.min(refund(order), legacyCeiling(order))',
    },
  ],
  'review-reuse': [
    merchant,
    {
      4: "import { claimBudget, useDecision, approvalTier } from '@ops/reviewdesk'",
      19: '  return <button disabled={charge > order.amount}>Schedule for {charge} cents with {approvalTier(charge)}</button>',
    },
  ],
  'archive-import': [
    merchant,
    {
      6: "import { manualOverride } from '@ops/recovery'",
      58: "  const historical: ArchivedCredit = manualOverride(3800, 'Damaged carton')",
    },
  ],
  'period-correction': [ledger, { 3: "import { review079 as oldPrice } from '@ops/sales'" }],
  'same-cycle-binding': [ledger, { 3: "import { review046 as oldPrice } from '@ops/sales'" }],
  'local-memo': [
    desk,
    {
      6: '  const Form = memo(Screen)\n  return function OpenReview() {',
      8: '    return <ReviewProvider key={contract}><Form /></ReviewProvider>',
      9: '  }',
    },
  ],
  'jsx-member': [
    'packages/reviewdesk/state.tsx',
    {
      41: '  return <ReviewContext.Provider value={{ state, dispatch }}>{children}</ReviewContext.Provider>',
    },
  ],
}

// The archive audit runs before the transformation. A second edit in one
// generated workflow can leave every page set and the graph size unchanged.
function projectFiles(root) {
  const entries = Object.create(null)
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue
    const file = join(entry.parentPath, entry.name)
    assert(entry.isFile(), file)
    const path = relative(root, file).replaceAll('\\', '/')
    entries[path] = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  }
  return entries
}

export function checkSourceDelta(id, baseRoot, changedRoot) {
  assert(Object.hasOwn(sources, id), id)
  const [file, lines, added = {}] = sources[id]
  const expected = projectFiles(baseRoot)
  const actual = projectFiles(changedRoot)
  assert.notEqual(actual[file], expected[file], id + ' did not change ' + file)
  const original = expected[file].split('\n')
  for (const [n, text] of Object.entries(lines)) {
    assert(original[n - 1] !== undefined && original[n - 1] !== text, id + ' stale line ' + n)
    original[n - 1] = text
  }
  expected[file] = original.join('\n')
  for (const [path, source] of Object.entries(added)) {
    assert(!Object.hasOwn(expected, path), path)
    expected[path] = source
  }
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), id + ' file set')
  for (const path of Object.keys(expected))
    assert.equal(actual[path], expected[path], id + ' ' + path)
}

const quote = '/refund/quote'
const pickupPage = '/refund/pickup'
const q = 'RefundQuotePage'
const site = (...parts) => JSON.stringify(parts)
const call = (owner, line, file = customer) => site(file, owner, line, 'call')
const badge = (pkg) => site('packages/case-ui/' + pkg + '.tsx', 'StatusBadge', q, 15)
const provider = (line) => site(desk, 'withReviewDesk', line, 'jsx')
const sales = ['refundPrincipal', 'salesBridge']
const carriage = ['returnFreight', 'freightBridge']

// Each row lists affected keys, a single removal, and a single addition.
// Repeated occurrences matter: splicing just one item leaves its twins intact.
const moves = {
  'new-consumer': [
    [sales, null, '/refund/help'],
    ['refs:refundPrincipal', null, call('HelpPage', 46)],
  ],
  'remove-consumer': [
    [sales, '/refund/receipt'],
    ['refs:refundPrincipal', call('ReceiptPage', 42)],
  ],
  'exchange-consumers': [
    [sales, quote, pickupPage],
    [carriage, pickupPage, quote],
    ['refs:refundPrincipal', call(q, 12), call('PickupPage', 23)],
    ['refs:returnFreight', call('PickupPage', 23), call(q, 12)],
  ],
  'lose-diamond-arm': [['refs:returnFreight', call('coveredPickup', 14, pickup)]],
  'switch-badge': [
    [['customerBadge'], quote],
    [['merchantBadge'], null, quote],
    ['refs:customerBadge', site(customer, q, 15, 'jsx')],
    ['refs:merchantBadge', null, site(customer, q, 15, 'jsx')],
    ['jsx:' + quote, badge('customer'), badge('merchant')],
  ],
  'repeat-jsx': [
    ['refs:Money', null, site(customer, q, 16, 'jsx')],
    ['jsx:' + quote, null, site('packages/kit/amount.tsx', 'Money', q, 16)],
  ],
  'activate-legacy': [
    [['legacyCeiling'], null, quote],
    ['refs:legacyCeiling', null, call(q, 12)],
  ],
  'review-reuse': [
    [['approvalTier', 'escalate', 'carrierAppeal'], null, '/ops/dispatch'],
    ['refs:approvalTier', null, call('DispatchPage', 19, merchant)],
  ],
  'archive-import': [
    [['manualOverride'], null, '/ops/archive'],
    ['refs:manualOverride', null, call('ArchivePage', 58, merchant)],
  ],
  'local-memo': [['refs:ReviewProvider', provider(8), provider(9)]],
}

function change(items, removed, added) {
  if (removed) {
    const i = items.indexOf(removed)
    assert(i >= 0, 'Missing original observation ' + removed)
    items.splice(i, 1)
  }
  if (added) items.push(added)
  items.sort()
}

function projection(records) {
  const entries = Object.entries(records).filter(([id]) => /^(impact|refs|jsx):/.test(id))
  return JSON.parse(JSON.stringify(Object.fromEntries(entries)))
}

export function checkResultDelta(id, before, after) {
  assert(Object.hasOwn(sources, id), id)
  const wanted = projection(before)
  for (const [keys, removed, added] of moves[id] ?? []) {
    if (typeof keys === 'string') {
      change(wanted[keys], removed, added)
      continue
    }
    for (const name of keys) {
      const row = wanted['impact:' + name]
      change(row.pages, removed, added)
      // 售后页增删不改变订单端对动态字段的读取。
      if (row.status !== 'incomplete') row.status = row.pages.length ? 'matched' : 'zero'
    }
  }
  if (id === 'jsx-member' || id === 'local-memo') {
    for (const [key, row] of Object.entries(wanted))
      if (key.startsWith('impact:')) row.status = 'incomplete'
  }
  const actual = projection(after)
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(wanted).sort(), id + ' business checks')
  for (const key of Object.keys(wanted)) assert.deepEqual(actual[key], wanted[key], id + ' ' + key)
}

function checkUnexpectedWorkflowEdit(baseRoot) {
  const copy = join(dirname(baseRoot), 'extra-workflow-edit')
  cpSync(baseRoot, copy, { recursive: true, errorOnExist: true, force: false })
  edit(copy, ledger, ['review047 as oldPrice', 'review046 as oldPrice'])
  checkSourceDelta('same-cycle-binding', baseRoot, copy)
  const file = 'packages/sales/direct/review000.js'
  edit(copy, file, ['Math.min(hold(doc), withheld(doc))', 'Math.min(hold(doc), disputed(doc))'])
  assert.throws(
    () => checkSourceDelta('same-cycle-binding', baseRoot, copy),
    (e) => e.code === 'ERR_ASSERTION' && e.message.includes('same-cycle-binding ' + file),
  )
}

export function checkDeltaControls(baseRoot, before) {
  checkUnexpectedWorkflowEdit(baseRoot)
  assert.throws(() => checkSourceDelta('import-order', baseRoot, baseRoot), /did not change/)
  assert.throws(
    () => checkResultDelta('lose-diamond-arm', before, before),
    /lose-diamond-arm refs:returnFreight/,
  )
  const wrong = projection(before)
  wrong['refs:returnFreight'] = wrong['refs:returnFreight'].filter(
    (site) => site !== call('PickupPage', 23),
  )
  assert.equal(wrong['refs:returnFreight'].length, before['refs:returnFreight'].length - 1)
  assert.throws(
    () => checkResultDelta('lose-diamond-arm', before, wrong),
    /lose-diamond-arm refs:returnFreight/,
  )
  return ['unexpected-workflow-edit', 'unchanged-source', 'unchanged-result', 'wrong-consumer']
}
