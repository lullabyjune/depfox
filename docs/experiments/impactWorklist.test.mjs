// node --test docs/experiments/impactWorklist.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compile, explain, key, propagate, sourcesFor } from './impactWorklist.mjs'

const fact = (symbol, member = 'value', target = 'web') => ({ symbol, member, target })
const rule = (from, input, to, output, target) => ({ from, input, to, output, target })
const link = (from, to) => rule(from, 'value', to, 'value')

// 独立对照。逐轮扫描原始规则表，不建邻接、不用队列，每轮只读上一轮的完整结果。
function saturate(rows, seeds) {
  const known = []
  function insert(state) {
    const found = known.some(old => old.symbol === state.symbol
      && old.member === state.member && old.target === state.target)
    if (!found) known.push(state)
  }
  for (const seed of seeds) insert(seed)
  let size = -1
  while (size !== known.length) {
    size = known.length
    const previous = known.slice()
    for (const row of rows) {
      for (const state of previous) {
        if (state.symbol !== row.from || state.member !== row.input) continue
        if (row.target !== undefined && row.target !== state.target) continue
        insert(fact(row.to, row.output, state.target))
      }
    }
  }
  return known
}

// 保留状态的三个独立维度。对照计算不能复用待测索引的键编码。
const describe = ({ symbol, member, target }) => [symbol, member, target]
const reached = run => [...run.reached.values()].map(item => describe(item.state)).sort()

function compare(rows, seeds, out = compile(rows), reversed = compile(rows.toReversed())) {
  const expected = saturate(rows, seeds).map(describe).sort()
  const fifo = propagate(out, seeds, { trackParents: true })
  const stack = propagate(out, seeds, { order: 'lifo' })
  const flipped = propagate(reversed, seeds.toReversed())
  for (const run of [fifo, stack, flipped]) {
    assert.deepEqual(reached(run), expected)
  }
  return fifo
}

// 专门用作反例的两种错误剪枝。命中过一次的 Symbol 或 Edge 永久跳过。
function lossy(out, seeds, mode) {
  const seen = new Set()
  const queue = seeds.slice()
  for (const state of queue) {
    if (mode === 'symbol' && seen.has(state.symbol)) continue
    if (mode === 'symbol') seen.add(state.symbol)
    for (const edge of out.get(state.symbol) ?? []) {
      if (mode === 'edge' && seen.has(edge)) continue
      const hits = edge.rules.filter(r => r.input === state.member
        && (r.target === undefined || r.target === state.target))
      if (!hits.length) continue
      if (mode === 'edge') seen.add(edge)
      for (const r of hits) queue.push(fact(edge.to, r.output, state.target))
    }
  }
  return queue.map(key)
}

const orderRules = [
  rule('subtotal', 'value', 'summary', 'subtotal'),
  link('subtotal', 'tax'),
  rule('tax', 'value', 'summary', 'tax'),
  rule('summary', 'subtotal', 'view', 'amount'),
  rule('summary', 'tax', 'view', 'vat', 'web'),
  rule('view', 'amount', 'AmountCell', 'value'),
  rule('view', 'vat', 'TaxCell', 'value'),
  rule('view', 'vat', 'tax', 'value', 'web'), // 人工反馈环，已处理过的 tax.value 再次到达。
]

test('同一对端点，两条规则先后命中。只记 Symbol 或 Edge 均漏掉 TaxCell', () => {
  const out = compile(orderRules)
  assert.equal(out.get('summary').length, 1)
  assert.equal(out.get('summary')[0].rules.length, 2)
  const seeds = [fact('subtotal')]
  const goal = fact('TaxCell')
  for (const mode of ['symbol', 'edge']) {
    assert.ok(!lossy(out, seeds, mode).includes(key(goal)))
  }
  const got = compare(orderRules, seeds)
  assert.equal(got.reached.size, 8)
  assert.equal(got.checks, 13)
  assert.equal(got.hits, 8)
  assert.ok(got.reached.has(key(fact('AmountCell'))))
  assert.deepEqual(explain(got, goal), [
    fact('subtotal'), fact('tax'), fact('summary', 'tax'), fact('view', 'vat'), goal,
  ])
})

test('同一 Symbol 通过环带回新字段，第二次有新增，第三次再遇相同字段才停止', () => {
  const rows = [
    rule('A', 'x', 'B', 'raw'), rule('B', 'raw', 'A', 'y'),
    rule('A', 'y', 'B', 'raw'), rule('A', 'y', 'Page', 'value'),
  ]
  const { reached } = compare(rows, [fact('A', 'x')])
  assert.equal(reached.size, 4)
  assert.ok(reached.has(key(fact('Page'))))
})

test('同一字段在两个 Target 各自传播，不得混合两个不相容的条件', () => {
  const rows = [
    rule('A', 'x', 'B', 'y', 'web'), rule('B', 'y', 'Page', 'value', 'h5'),
  ]
  const first = compare(rows, [fact('A', 'x', 'web')])
  assert.equal(first.reached.size, 2)
  const second = compare(rows, [fact('A', 'x', 'web'), fact('B', 'y', 'h5')])
  assert.equal(second.reached.size, 4)
  assert.ok(second.reached.has(key(fact('Page', 'value', 'h5'))))
  const mixed = compare(orderRules, [fact('summary', 'subtotal', 'web'), fact('summary', 'tax', 'h5')])
  assert.equal(mixed.reached.size, 4)
  assert.ok(!mixed.reached.has(key(fact('TaxCell'))))
})

test('两个起点先后汇合。联合查询只能给一个代表原因，按源重查可得到两个原因', () => {
  const rows = [link('A', 'Shared'), link('B', 'Via'), link('Via', 'Shared'), link('Shared', 'Page')]
  const seeds = [fact('A'), fact('B')]
  const goal = fact('Page')
  const union = compare(rows, seeds)
  assert.equal(explain(union, goal)[0].symbol, 'A')
  const combined = new Set()
  for (const seed of seeds) {
    const single = compare(rows, [seed])
    assert.deepEqual(explain(single, goal)[0], seed)
    for (const state of single.reached.keys()) combined.add(state)
  }
  assert.deepEqual(new Set(union.reached.keys()), combined)
})

test('Page 已经出队后第二个来源才到达 b，仍可回查两个来源，b 的下游只展开一次', () => {
  const rows = [
    link('A', 'b'), link('b', 'X'), link('X', 'Page'), link('X', 'b'),
    link('C', 'D'), link('D', 'E'), link('E', 'F'), link('F', 'b'),
  ]
  const expanded = []
  const select = (out, state) => {
    expanded.push(state.symbol)
    return out.get(state.symbol) ?? []
  }
  const seeds = [fact('A'), fact('C')]
  const result = propagate(compile(rows), seeds, { trackParents: true, select })
  assert.deepEqual(expanded, ['A', 'C', 'b', 'D', 'X', 'E', 'Page', 'F'])
  assert.equal(result.checks, 8)
  assert.equal(result.parents.get(key(fact('b'))).length, 3)
  assert.deepEqual(sourcesFor(result, fact('Page')), seeds.map(key))
  assert.deepEqual(sourcesFor(result, fact('D')), [key(fact('C'))])
  assert.deepEqual(explain(result, fact('Page')).map(s => s.symbol), ['A', 'b', 'X', 'Page'])
})

test('30 轮菱形汇合，2^30 条到终点的路径，联合查询检查 120 条规则', () => {
  const rows = []
  for (let i = 0; i < 30; i++) {
    for (const side of ['L', 'R']) {
      rows.push(link('J' + i, side + i), link(side + i, 'J' + (i + 1)))
    }
  }
  const got = compare(rows, [fact('J0')])
  assert.equal(got.reached.size, 91)
  assert.equal(got.checks, 120)
  assert.equal([...got.parents.values()].reduce((n, group) => n + group.length, 0), 120)
  assert.equal(explain(got, fact('J30')).length, 61)
})

test('热点对象的 2000 个独立字段。只按 Symbol 定位可能仍会检查 400 万次', () => {
  const rows = []
  const seeds = []
  for (let i = 0; i < 2000; i++) {
    rows.push(rule('model', 'k' + i, 'Page' + i, 'value'))
    seeds.push(fact('model', 'k' + i))
  }
  const baseline = propagate(compile(rows), seeds)
  // 实验只支持精确字段。这里单独建立按输入字段分组的候选表，复用同一个传播过程。
  const fields = new Map()
  for (const [member, group] of Map.groupBy(rows, row => row.input)) {
    fields.set(member, compile(group))
  }
  const byMember = (index, state) => index.get(state.member)?.get(state.symbol) ?? []
  const indexed = propagate(fields, seeds, { select: byMember })
  assert.equal(baseline.checks, 4_000_000)
  assert.equal(indexed.checks, 2000)
  assert.equal(indexed.reached.size, 4000)
  const expected = [...seeds, ...seeds.map((_, i) => fact('Page' + i))].map(describe).sort()
  assert.deepEqual(reached(indexed), expected)
  assert.deepEqual(reached(baseline), expected)
  assert.deepEqual([...indexed.reached.keys()].sort(), [...baseline.reached.keys()].sort())
})

function subsets(items, start) {
  const sets = []
  for (let mask = start; mask < 2 ** items.length; mask++) {
    sets.push(items.filter((_, bit) => mask & (1 << bit)))
  }
  return sets
}

// 允许多条合法路径。按原始规则核对每一步，不能用到达了同名终点代替来源正确。
function verifyReason(result, goal, expected, rows) {
  const origins = sourcesFor(result, goal).map(id => result.reached.get(id).state)
  assert.deepEqual(origins, expected)
  const path = explain(result, goal)
  if (!expected.length) return assert.equal(path, null)
  assert.deepEqual(path.at(-1), goal)
  const matches = (a, b) => a.symbol === b.symbol && a.member === b.member && a.target === b.target
  assert(expected.some(seed => matches(seed, path[0])))
  for (const [i, next] of path.entries()) {
    if (i === 0) continue
    const prev = path[i - 1]
    assert(!path.slice(0, i).some(s => matches(s, next)))
    assert.equal(prev.target, next.target)
    assert(rows.some(r => r.from === prev.symbol && r.input === prev.member
      && r.to === next.symbol && r.output === next.member
      && (r.target === undefined || r.target === next.target)))
  }
}

test('穷举四个状态间的 4096 张有向图 × 15 种非空起点集合', () => {
  const states = [fact('A', 'x'), fact('A', 'y'), fact('B', 'x'), fact('B', 'y')]
  const candidates = []
  for (const src of states) {
    for (const dst of states) {
      if (src !== dst) candidates.push(rule(src.symbol, src.member, dst.symbol, dst.member))
    }
  }
  const inputs = subsets(states, 1)
  let count = 0
  for (const rows of subsets(candidates, 0)) {
    const out = compile(rows)
    const reversed = compile(rows.toReversed())
    const single = new Map(states.map(s => [s, saturate(rows, [s])]))
    for (const seeds of inputs) {
      const result = compare(rows, seeds, out, reversed)
      for (const goal of states) {
        const expected = seeds.filter(seed => single.get(seed).some(state =>
          state.symbol === goal.symbol && state.member === goal.member && state.target === goal.target))
        verifyReason(result, goal, expected, rows)
      }
      count++
    }
  }
  assert.equal(count, 61440)
})
