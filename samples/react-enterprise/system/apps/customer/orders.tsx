import { memo } from 'react'
import { useLegacyOrder as useDetail, useTenant } from '@ops/order'
import { AmountCell as Money, withPermission, withAudit, RenderAmount } from '@ops/kit'

export function OrderDetail() {
  const order = useDetail()
  const { price: invoice } = order
  const { total: amount } = invoice
  return <Money cents={amount} />
}

export const SecuredOrder = withPermission('orders')(withAudit(memo(OrderDetail)))

export function DiscountPage() {
  const { price: { discount: saving } } = useDetail()
  return <Money cents={saving} />
}

export function SummaryPage() {
  const { price } = useDetail()
  const { total } = price
  return <section><Money cents={total} /><Money cents={total / 2} /></section>
}

export function ContractPage() {
  const { price } = useDetail()
  const contractPrice = { ...price, total: 9900 }
  return <Money cents={contractPrice.total} />
}

export function CurrencyPage() {
  const { price: { total, discount, ...rest } } = useDetail()
  return <span>{rest.currency}</span>
}

export function PreviewPage() {
  const { price } = useDetail()
  return <RenderAmount value={price.total} render={value => <Money cents={value} />} />
}

export function CustomPage() {
  const { field } = useTenant()
  const { price } = useDetail()
  return <span>{price[field]}</span>
}

// Legacy offline audit preview. Both the prop and the data are local.
export function AuditPage() {
  const useDetail = () => ({ price: { total: 100 } })
  return <pre>{useDetail().price.total}</pre>
}
