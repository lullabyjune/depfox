import { total, quote, receipt } from '@orders/pricing'

/** @feat order.submit 提交订单 */
export const submit = () => total(2, 0)
/** @feat order.quote 试算运费 */
export const delivery = () => quote()
/** @feat order.cancel 撤销订单 */
export const cancel = () => receipt()

const useOrder = () => ({ actions: { submit, delivery, cancel } })
const withBadge = (Page: () => unknown) => () => <section><Page /></section>
export const Order = withBadge(() => {
  const { actions } = useOrder()
  const { submit: confirm, delivery: estimate, cancel: back } = actions
  return <p>{confirm()} {estimate()} {back()}</p>
})
export const Shipping = () => <p>{delivery()}</p>
export const Audit = () => <p>{cancel()}</p>
