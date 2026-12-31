import { total, retry, hold, receipt } from '@orders/pricing'

/** @feat order.submit 柜台提交订单 */
export const submit = () => total(1, 0)
/** @feat order.retry 重新结算 */
export const recover = () => retry(2, 1)
/** @feat order.hold 冻结保证金 */
export const freeze = () => hold()

export const Order = () => <b>{submit()}</b>
export const Recovery = () => <b>{recover()}</b>
export const Freeze = () => <b>{freeze()}</b>
export const Historical = () => <b>{receipt()}</b>
