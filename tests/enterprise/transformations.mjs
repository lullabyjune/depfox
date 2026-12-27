// Each operation starts from the same fixed worktree and a private copy of
// the business contract. Never derive deltas from one of DepFox's answers.
import { edit, remove, changePages } from './fixture-edits.mjs'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

const customer = 'apps/customer/aftercare.tsx'
const merchant = 'apps/merchant/operations.tsx'
const barrel = 'packages/legacy-returns/returns.ts'
const screen = 'packages/case-ui/desk.tsx'
const amount = '<AmountCell cents={principal} />'

function call(owner, line, file = customer) {
  return { file, owner, line, usage: 'call' }
}
function transform(id, kind, reason, apply) {
  return { id, kind, reason, apply }
}

export const transformations = [
  transform(
    'rename-local',
    'preserve',
    'Rename the import and its use, retaining the original declaration.',
    (root, g) => {
      edit(
        root,
        customer,
        ['refundPrincipal as refund,', 'refundPrincipal as eligibleRefund,'],
        ['= refund(order)', '= eligibleRefund(order)'],
      )
      g.queries.refundPrincipal.bindings[0].local = 'eligibleRefund'
    },
  ),
  transform(
    'transparent-barrel',
    'preserve',
    'Add a vendor compatibility layer in front of the legacy outlet.',
    (root, g) => {
      edit(root, barrel, ["export * from './pricing'", "export * from './compat'"])
      writeFileSync(
        join(root, 'packages/legacy-returns/compat.ts'),
        "export * from './pricing'\n",
        { flag: 'wx' },
      )
      g.queries.refundPrincipal.forwards.push({
        file: 'packages/legacy-returns/compat.ts',
        name: '*',
        line: 1,
      })
    },
  ),
  transform(
    'same-binding-diamond',
    'preserve',
    'Two star paths to the same name and declaration must not become ambiguous.',
    (root) => {
      edit(root, barrel, [
        "export * from './pricing'",
        "export * from './pricing'\nexport * from './second'",
      ])
      writeFileSync(
        join(root, 'packages/legacy-returns/second.ts'),
        "export { creditNoteAmount } from './pricing'\n",
        { flag: 'wx' },
      )
    },
  ),
  transform(
    'shadow-parameter',
    'preserve',
    'A local parameter shadows the imported refund alias in a sibling function.',
    (root) => {
      edit(root, customer, [
        'Keep the carrier receipt for 30 days.',
        'Keep the receipt for {((refund: number) => refund * 2)(15)} days.',
      ])
    },
  ),
  transform(
    'import-order',
    'preserve',
    'Exchange two workspace imports without changing the page implementation.',
    (root, g) => {
      g.queries.refundPrincipal.bindings[1].line = 5
      const a = "import { returnFreight } from '@ops/carriage'"
      const b = "import { creditNoteAmount } from '@ops/legacy-returns'"
      edit(root, customer, [[a, b].join('\n'), [b, a].join('\n')])
    },
  ),
  transform(
    'new-consumer',
    'change',
    'Show the estimated principal on the help page as well.',
    (root, { queries: q }) => {
      edit(root, customer, [
        'Keep the carrier receipt for 30 days.',
        'Keep the receipt. Refund limit {refund(useTenant())}.',
      ])
      for (const row of [q.refundPrincipal, q.salesBridge]) changePages(row, null, '/refund/help')
      q.refundPrincipal.uses.push(call('HelpPage', 46))
    },
  ),
  transform(
    'remove-consumer',
    'change',
    'Archived receipts now show the stored amount, dropping one live consumer.',
    (root, { queries: q }) => {
      edit(root, customer, ['{creditNoteAmount(order)}', '{order.amount}'])
      for (const row of [q.refundPrincipal, q.salesBridge]) changePages(row, '/refund/receipt')
      remove(q.refundPrincipal, 'ReceiptPage')
      q.refundPrincipal.bindings[1].used = false
    },
  ),
  transform(
    'exchange-consumers',
    'change',
    'Swap two quote sources. Both individual counts and their union remain unchanged.',
    (root, { queries: q }) => {
      edit(
        root,
        customer,
        ['= refund(order)', '= returnFreight(order)'],
        [
          '= returnFreight(order)\n  return <RenderAmount',
          '= refund(order)\n  return <RenderAmount',
        ],
      )
      for (const row of [q.refundPrincipal, q.salesBridge])
        changePages(row, '/refund/quote', '/refund/pickup')
      for (const row of [q.returnFreight, q.freightBridge])
        changePages(row, '/refund/pickup', '/refund/quote')
      remove(q.refundPrincipal, 'RefundQuotePage')
      remove(q.returnFreight, 'PickupPage')
      q.refundPrincipal.uses.push(call('PickupPage', 23))
      q.returnFreight.uses.push(call('RefundQuotePage', 12))
    },
  ),
  transform(
    'lose-diamond-arm',
    'change',
    'The direct freight call remains after removing it from the subsidy calculation.',
    (root, { queries: q }) => {
      edit(root, q.coveredPickup.file, [
        'const freight = returnFreight(order)',
        'const freight = Math.floor(order.amount / 25)',
      ])
      remove(q.returnFreight, 'coveredPickup')
    },
  ),
  transform(
    'switch-badge',
    'change',
    'Replace a component with the same declaration name from a different package file.',
    (root, g) => {
      edit(
        root,
        customer,
        ['{ CustomerBadge }', '{ CustomerBadge, MerchantBadge }'],
        ['<CustomerBadge refund={principal} />', '<MerchantBadge exposure={principal} />'],
      )
      const { customerBadge: a, merchantBadge: b } = g.queries
      changePages(a, '/refund/quote')
      changePages(b, null, '/refund/quote')
      remove(a, 'RefundQuotePage')
      b.uses.push({ ...call('RefundQuotePage', 15), usage: 'jsx' })
      g.components['/refund/quote'].find((s) => s.file === a.file).file = b.file
    },
  ),
  transform(
    'repeat-jsx',
    'change',
    'Render another instance at the identical line and owner.',
    (root, g) => {
      edit(root, customer, [amount, amount + amount])
      const money = g.queries.Money
      money.uses.push({ ...call('RefundQuotePage', 16), usage: 'jsx' })
      g.components['/refund/quote'].push({
        file: money.file,
        name: money.name,
        owner: 'RefundQuotePage',
        line: 16,
      })
    },
  ),
  transform(
    'activate-legacy',
    'change',
    'An unused historical ceiling becomes a live constraint.',
    (root, { queries: q }) => {
      edit(root, customer, ['= refund(order)', '= Math.min(refund(order), legacyCeiling(order))'])
      changePages(q.legacyCeiling, null, '/refund/quote')
      q.legacyCeiling.uses.push(call('RefundQuotePage', 12))
      q.legacyCeiling.bindings[0].used = true
    },
  ),
  transform(
    'review-reuse',
    'change',
    'Dispatch escalates a dispute through the three-package cycle.',
    (root, { queries: q }) => {
      edit(
        root,
        merchant,
        ['{ claimBudget, useDecision }', '{ claimBudget, useDecision, approvalTier }'],
        [
          'Schedule pickup for {charge} cents',
          'Schedule for {charge} cents with {approvalTier(charge)}',
        ],
      )
      for (const row of [q.approvalTier, q.escalate, q.carrierAppeal])
        changePages(row, null, '/ops/dispatch')
      q.approvalTier.uses.push(call('DispatchPage', 19, merchant))
    },
  ),
  transform(
    'archive-import',
    'change',
    'Reopen a credit using the real manual override, previously used only as a type.',
    (root, g) => {
      edit(
        root,
        merchant,
        ['import type { manualOverride }', 'import { manualOverride }'],
        ["{ amount: 3800, reason: 'Damaged carton' }", "manualOverride(3800, 'Damaged carton')"],
      )
      changePages(g.queries.manualOverride, null, '/ops/archive')
      g.queries.manualOverride.uses.push(call('ArchivePage', 58, merchant))
    },
  ),
  transform(
    'same-cycle-binding',
    'change',
    'Use another sales revision in the same cycle. Keep every page and change the exact binding.',
    (root, g) => {
      edit(root, 'apps/admin/period-close.tsx', ['review047 as oldPrice', 'review046 as oldPrice'])
      g.periods['/ledger/refund'].sales = 46
    },
  ),
  transform(
    'period-correction',
    'change',
    'Reopen the original refund book with a later sales contract. Only two blocks per peer are added.',
    (root, g) => {
      edit(root, 'apps/admin/period-close.tsx', ['review047 as oldPrice', 'review079 as oldPrice'])
      g.periods['/ledger/refund'].sales = 79
    },
  ),
  transform(
    'local-memo',
    'gap',
    'A local result of memo() has no statically traceable JSX binding.',
    (root, g) => {
      edit(
        root,
        screen,
        [
          'return memo(function OpenReview() {',
          'const Form = memo(Screen)\n  return function OpenReview() {',
        ],
        ['<Screen />', '<Form />'],
        ['  })\n}', '  }\n}'],
      )
      g.queries.ReviewProvider.uses[0].line = 9
      g.gaps.push({ code: 'unknown-jsx', file: screen, line: 9 })
    },
  ),
  transform(
    'jsx-member',
    'gap',
    'JSX member access reports a graph gap without losing unrelated origins.',
    (root, g) => {
      const file = g.queries.reduceReview.file
      edit(
        root,
        file,
        ['<ReviewValue value=', '<ReviewContext.Provider value='],
        ['</ReviewValue>', '</ReviewContext.Provider>'],
      )
      g.gaps.push({ code: 'unsupported', file, line: 41 })
    },
  ),
]
