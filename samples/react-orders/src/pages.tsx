import { Action as B, Badge } from './index'
function InternalButton() {
  return <B />
}
export const OrderPage = () => <InternalButton />
export const AuditPage = () => <Badge />
export const Preview = () => <InternalButton />
