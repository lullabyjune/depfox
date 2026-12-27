// Expected values are calculated from a domain model, not source or DepFox's graph.
export const nodeFile = (c, i) => `src/${c.id}/N${i}.tsx`
export const pageFile = (c, i) => `src/${c.id}/Page${i}.tsx`
const nodeName = (i) => 'N' + i
export function expectations(c, origin) {
  const reach = Array.from({ length: 3 }, (_, i) => Array.from({ length: 3 }, (_, j) => i === j))
  for (const [from, to] of c.links) reach[from][to] = true
  // Transitive closure independent of Consumer's propagation algorithm.
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) reach[i][j] ||= reach[i][k] && reach[k][j]
  const pages = [0, 1, 2].filter((i) => reach[i][origin]).map((i) => `/${c.id}/${i}`)
  if (reach[0][origin] || reach[1][origin]) pages.push(`/${c.id}/shared`)
  const direct = [
    `${pageFile(c, origin)}:Page${origin}:jsx`,
    ...c.links
      .filter(([, to]) => to === origin)
      .map(([from]) => `${nodeFile(c, from)}:${nodeName(from)}:jsx`),
  ]
  return { pages: pages.sort(), direct: direct.sort() }
}
