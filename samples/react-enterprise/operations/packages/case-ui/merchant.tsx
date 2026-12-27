export function StatusBadge({ exposure }: { exposure: number }) {
  return <strong data-priority={exposure > 25000}>{exposure > 25000 ? 'Priority' : 'Standard'}</strong>
}
