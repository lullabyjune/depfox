export function discountedTotal(cents: number) {
  return Math.round(cents * 0.85)
}

export function shippingFee(cents: number) {
  return cents >= 5000 ? 0 : 500
}
