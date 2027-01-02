import { Route } from 'react-router-dom'
import { useTenant } from '@ops/order'
import { review047 as oldPrice } from '@ops/sales'
import { review031 as returnValue } from '@ops/returns'
import { review111 as rebateReserve } from '@ops/rebates'
import { review015 as remitted } from '@ops/settlement'
import { review063 as freightBill } from '@ops/freight'
import { review079 as borderDuty } from '@ops/duties'
import { review095 as creditExposure } from '@ops/credit'
import { review111 as insured } from '@ops/insurance'

// Accounting must reopen the historic contract, even if the tenant has since
// negotiated different terms. Each book closed under a different revision.
function usePosting(year: number) {
  const { amount, region, contract } = useTenant()
  const paid = Math.floor(amount * 0.75)
  return {
    amount, year, region, paid, reserved: amount - paid, disputed: year < 2016 ? paid : 0,
    minimum: 0, limit: amount, locked: true, signatures: 2, stage: contract % 4,
  }
}
/** @feat ledger.variance 退款差异核对 */
function RefundVariance() {
  const posting = usePosting(2015)
  const variance = oldPrice(posting, 128) - returnValue(posting, 128)
  return <output>Unreconciled refunds {variance}</output>
}
/** @feat ledger.rebate 返利计提 */
function RebateProvision() {
  const posting = usePosting(2019)
  const reserve = rebateReserve(posting, 128)
  const paid = remitted(posting, 128)
  return <p>Outstanding rebate {Math.max(0, reserve - paid)}</p>
}
/** @feat ledger.inbound 到岸成本核算 */
function LandedCost() {
  const posting = usePosting(2017)
  const cost = freightBill(posting, 128) + borderDuty(posting, 128)
  return <p>Inbound freight and duties {cost}</p>
}
/** @feat ledger.chargeback 拒付风险核算 */
function ChargebackExposure() {
  const posting = usePosting(2018)
  const credit = creditExposure(posting, 128)
  const recovery = insured(posting, 128)
  return <p>Uninsured credit {Math.max(0, credit - recovery)}</p>
}

export const periodClose = <>
  <Route path="/ledger/refund" element={<RefundVariance />} />
  <Route path="/ledger/reserve" element={<RebateProvision />} />
  <Route path="/ledger/carrier" element={<LandedCost />} />
  <Route path="/ledger/chargeback" element={<ChargebackExposure />} />
</>
