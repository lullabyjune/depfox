import { forwardRef, memo, type ReactNode } from 'react'

export const Money = memo(forwardRef<HTMLOutputElement, { cents: number }>(
  function Amount({ cents }, ref) {
    return <output ref={ref}>{(cents / 100).toFixed(2)}</output>
  }
))

export function RenderAmount({ value, render }: { value: number; render: (n: number) => ReactNode }) {
  return <section>{render(value)}</section>
}
