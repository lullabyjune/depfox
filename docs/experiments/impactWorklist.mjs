// 仅验证有限的成员标签、保持 Target 的单输入规则。非正式引擎或快照格式。
// 用短元组编码单个状态，便于断言。大型工作区需要稠密 ID 和紧凑的工作队列。
export function key({ symbol, member, target }) {
  return JSON.stringify([symbol, member, target])
}

// 模拟冻结时按 from 分组、按 to 归并。不同条件和证据仍然独立。
export function compile(rows) {
  const groups = Map.groupBy(rows, row => row.from)
  const out = new Map()
  for (const [from, group] of groups) {
    const edges = []
    for (const [to, rules] of Map.groupBy(group, row => row.to)) {
      edges.push({ from, to, rules })
    }
    out.set(from, edges)
  }
  return out
}

function outgoing(out, state) {
  return out.get(state.symbol) ?? []
}

// 一次查询只求联合影响。若需多源解释，记录每条命中的直接转移，包括终点已知的转移。
export function propagate(out, seeds, options = {}) {
  const { order = 'fifo', select = outgoing, trackParents = false } = options
  const reached = new Map()
  const parents = trackParents ? new Map() : null
  const queue = []
  let read = 0
  let checks = 0
  let hits = 0
  function offer(state, previous = null, rule = null) {
    const id = key(state)
    if (parents && previous !== null) {
      if (!parents.has(id)) parents.set(id, [])
      parents.get(id).push({ previous, rule })
    }
    if (reached.has(id)) return
    reached.set(id, { state, previous, rule })
    queue.push(id)
  }

  for (const seed of seeds) offer(seed)
  while (queue.length > read) {
    const id = order === 'fifo' ? queue[read++] : queue.pop()
    const { state } = reached.get(id)
    for (const edge of select(out, state)) {
      for (const rule of edge.rules) {
        checks++
        if (rule.target !== undefined && rule.target !== state.target) continue
        if (rule.input !== state.member) continue
        hits++
        offer({ symbol: edge.to, member: rule.output, target: state.target }, id, rule)
      }
    }
  }
  return { reached, checks, hits, parents, roots: seeds.map(key) }
}

// 对一个指定目标回查来源。起点也可能被其他起点触及，不能在那里提前结束。
export function sourcesFor(result, goal) {
  if (!result.parents) throw new Error('Enable trackParents for attribution')
  const upstream = new Set([key(goal)])
  for (const id of upstream) {
    for (const step of result.parents.get(id) ?? []) upstream.add(step.previous)
  }
  return result.roots.filter(root => upstream.has(root))
}

// 一条代表路径。只跟随首次发现时的前驱，循环中也能回到起点。
export function explain(result, goal) {
  let item = result.reached.get(key(goal))
  if (!item) return null
  const path = []
  while (item) {
    path.push(item.state)
    if (item.previous === null) break
    item = result.reached.get(item.previous)
  }
  return path.reverse()
}
