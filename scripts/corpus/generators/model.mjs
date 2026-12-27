// Finite input model. This module does not import DepFox.
export const nodes = [0, 1, 2]
export const arcs = nodes.flatMap((from) =>
  nodes.filter((to) => from !== to).map((to) => [from, to]),
)
export const styles = ['named', 'alias', 'barrel']
export function enumerate() {
  return styles.flatMap((style) =>
    Array.from({ length: 2 ** arcs.length }, (_, mask) => ({
      id: style + '-' + String(mask).padStart(2, '0'),
      style,
      mask,
      links: arcs.filter((_, i) => mask & (1 << i)),
    })),
  )
}
