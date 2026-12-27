export function StatusBadge({ refund }: { refund: number }) {
  return <span role="status">{refund > 0 ? 'Refund available' : 'Receipt required'}</span>
}
