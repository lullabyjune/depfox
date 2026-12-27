// Run without read permission for application sources, Git, or build plugins.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { verifyAnswer } from '../contracts/evidence.mjs'
import { checkPeriodEvidence } from './period-evidence.mjs'

const [dist, file, only] = process.argv.slice(2)
const gold = JSON.parse(readFileSync(0, 'utf8'))
const load = (entry) => import(pathToFileURL(join(dist, entry + '.js')).href)
const { parse } = await load('index')
const { impact } = await load('consumers/impact')
const { components } = await load('consumers/components')
const { refs } = await load('consumers/refs')
const g = parse(readFileSync(file, 'utf8'))
const { snapshot } = g
const rows = Object.entries(gold.queries)
const sorted = (values) => values.map((x) => JSON.stringify(x)).sort()
const selector = ({ file, name }) => ({ file, name, mode: 'declaration' })
const identity = (s) => [s.file, s.name]
const key = (s) => s.file + '#' + s.name
const hops = new Set(sorted(gold.audit.hops))
const issuesFor = (items) => sorted(items.map((d) => [d.code, d.file, d.line]))
const warnings = ({ widened = [] }) =>
  widened.map(({ file, line }) => ({ file, line, code: 'member-widened' }))
const status = (any) => {
  if (gold.gaps.length) return 'incomplete'
  return any ? 'matched' : 'zero'
}
const records = {}
let active

function observe(id, run) {
  if (only && only !== id) return
  assert(!Object.hasOwn(records, id), id)
  active = id
  const value = run()
  records[id] = value
  active = undefined
}

function mounts() {
  assert.deepEqual(issuesFor(g.diagnostics), issuesFor(gold.gaps), 'graph diagnostics')
  const routes = g.factsByKind('web.mount').map((f) => [f.data.path, g.symbol(f.symbol).name])
  assert.deepEqual(sorted(routes), sorted(Object.entries(gold.routes)), 'mount identities')
  return routes.length
}

function checkPaths(hit, ids, inputs) {
  const expected = new Map()
  for (const [i, key] of ids.entries()) {
    const origin = hit.origins[i]
    assert.equal(origin.ids.length, 1, 'selector cardinality')
    const [id] = origin.ids
    assert.deepEqual(identity(g.symbol(id)), identity(inputs[i]), 'origin identity')
    const { pages } = gold.queries[key]
    const widened = warnings(gold.queries[key])
    assert.deepEqual(origin.pages, [...pages].sort(), 'pages by origin')
    assert.deepEqual(issuesFor(origin.diagnostics), issuesFor(widened), 'origin diagnostics')
    const clean = pages.length ? 'matched' : 'zero'
    assert.equal(origin.status, widened.length ? 'incomplete' : clean, 'origin status')
    expected.set(id, pages)
  }
  const paths = hit.paths.map((p) => [p.root, p.mount.data.path])
  const wanted = [...expected].flatMap(([root, pages]) => pages.map((p) => [root, p]))
  assert.deepEqual(sorted(paths), sorted(wanted), 'paths by origin')
  for (const p of hit.paths) {
    assert.deepEqual(
      identity(g.symbol(p.mount.symbol)),
      identity(gold.audit.mounts[p.mount.data.path]),
      'mount identity',
    )
    assert.equal(new Set(p.path.map((n) => n.symbol.id)).size, p.path.length, 'cyclic explanation')
    for (let i = 1; i < p.path.length; i++) {
      const { symbol, via } = p.path[i]
      const hop = [key(p.path[i - 1].symbol), key(symbol), via.line, via.usage]
      assert(hops.has(JSON.stringify(hop)), 'unproven hop ' + JSON.stringify(hop))
    }
  }
}

function propagation(ids) {
  const inputs = ids.map((key) => selector(gold.queries[key]))
  const hit = impact(g, inputs)
  const pages = [...new Set(ids.flatMap((key) => gold.queries[key].pages))].sort()
  assert.deepEqual(hit.pages, pages, 'impact pages')
  assert.equal(hit.origins.length, ids.length, 'origin count')
  checkPaths(hit, ids, inputs)
  const wanted = [...new Set(ids)].flatMap((id) => {
    const q = gold.queries[id]
    return q.uses.map((r) => [q.file, q.name, r.file, r.owner, r.line, r.usage])
  })
  const actual = hit.direct.map((r) => [
    ...identity(g.symbol(r.source)),
    r.file,
    r.ownerName,
    r.line,
    r.usage,
  ])
  assert.deepEqual(sorted(actual), sorted(wanted), 'impact direct sites')
  // 重复输入都需要独立归因，但同一使用点在汇总里只出现一次。
  const widened = [...new Set(ids)].flatMap((id) => warnings(gold.queries[id]))
  assert.equal(hit.status, widened.length ? 'incomplete' : status(pages.length), 'query status')
  assert.deepEqual(issuesFor(hit.widened), issuesFor(widened), 'widened sites')
  assert.deepEqual(issuesFor(hit.graphDiagnostics), issuesFor(gold.gaps), 'graph diagnostics')
  assert.deepEqual(
    issuesFor(hit.diagnostics),
    issuesFor([...widened, ...gold.gaps]),
    'issue attribution',
  )
  verifyAnswer(snapshot, hit, inputs)
  if (ids.length === 1) return { pages: hit.pages, status: hit.status }
  return { paths: hit.paths.length, pages: hit.pages.length }
}

function references(row) {
  const input = selector(row)
  const hit = refs(g, [input])
  const sites = hit.direct.map((r) => [r.file, r.ownerName, r.line, r.usage])
  const wanted = row.uses.map((r) => [r.file, r.owner, r.line, r.usage])
  assert.deepEqual(sorted(sites), sorted(wanted), 'direct use sites')
  assert.equal(hit.origins.length, 1)
  assert.equal(hit.origins[0].ids.length, 1)
  const [id] = hit.origins[0].ids
  assert.deepEqual(identity(g.symbol(id)), identity(row))
  for (const use of hit.direct) assert.equal(use.source, id, 'reference source')
  assert.equal(hit.status, status(row.uses.length), 'refs status')
  assert.deepEqual(issuesFor(hit.graphDiagnostics), issuesFor(gold.gaps), 'refs graph diagnostics')
  assert.deepEqual(issuesFor(hit.diagnostics), issuesFor(gold.gaps))
  assert.equal(hit.origins[0].status, row.uses.length ? 'matched' : 'zero', 'refs origin')
  assert.deepEqual(hit.origins[0].diagnostics, [])
  for (const b of row.bindings ?? []) {
    const matches = hit.bindings.filter(
      (item) => item.file === b.file && item.imported === b.imported,
    )
    assert.deepEqual(
      matches.map((item) => [item.local, item.line, item.used, item.source]),
      [[b.local, b.line, b.used, id]],
      'import binding',
    )
  }
  for (const f of row.forwards ?? []) {
    const matches = hit.forwards.filter((item) => item.file === f.file && item.name === f.name)
    assert.deepEqual(
      matches.map((item) => item.line),
      [f.line],
      'public forwarding',
    )
  }
  verifyAnswer(snapshot, hit, [input])
  return sorted(sites)
}

function render(url, wanted) {
  const hit = components(g, url)
  const expected = wanted.map((s) => [s.file, s.name, s.owner, s.line])
  const actual = hit.direct.map((r) => [r.component?.file, r.component?.name, r.ownerName, r.line])
  assert.deepEqual(sorted(actual), sorted(expected), 'render sites')
  assert.deepEqual(
    hit.mounts.map((m) => [m.data.path, g.symbol(m.symbol).name]),
    [[url, gold.routes[url]]],
  )
  assert.equal(hit.status, status(wanted.length), 'components status')
  assert.deepEqual(issuesFor(hit.diagnostics), issuesFor(gold.gaps))
  verifyAnswer(snapshot, hit)
  return sorted(actual)
}

function checkWorkflow(id, row) {
  const [pkg, index] = id.split('/')
  const name = 'review' + index
  const input = selector({ file: 'packages/' + pkg + '/direct/' + name + '.js', name })
  const hit = impact(g, [input])
  assert.deepEqual(hit.pages, row.pages, 'contract pages')
  assert.equal(hit.origins.length, 1)
  const [origin] = hit.origins
  assert.deepEqual(origin.pages, row.pages, 'contract origin')
  assert.equal(origin.ids.length, 1)
  const [root] = origin.ids
  assert.deepEqual(identity(g.symbol(root)), identity(input))
  assert.equal(hit.status, 'incomplete')
  assert.equal(origin.status, 'incomplete')
  // Every quote uses the dynamic channel table twice (index and length).
  const issues = row.packages.flatMap((pkg) =>
    [0, 1].map(() => ({
      file: 'packages/' + pkg + '/index.js',
      line: 133,
      code: 'member-widened',
    })),
  )
  // 两个域每 16 个版本互相回退，所以返利规则也可经销售报价抵达自定义订单页。
  // 该动态读取只发生一次。两处渠道表各自的两次使用仍须分别保留。
  const reachesPrice = pkg === 'sales' || pkg === 'rebates'
  assert.equal(row.pages.includes('/custom'), reachesPrice, 'custom order reachability')
  if (reachesPrice) issues.push(...warnings(gold.queries.salesBridge))
  assert.deepEqual(issuesFor(origin.diagnostics), issuesFor(issues), 'contract warnings')
  assert.deepEqual(issuesFor(hit.widened), issuesFor(issues), 'contract widened sites')
  assert.deepEqual(
    issuesFor(hit.graphDiagnostics),
    issuesFor(gold.gaps),
    'contract graph diagnostics',
  )
  assert.deepEqual(issuesFor(hit.diagnostics), issuesFor([...issues, ...gold.gaps]))
  assert.deepEqual(hit.paths.map((p) => p.mount.data.path).sort(), row.pages)
  for (const p of hit.paths) {
    assert.equal(p.root, root)
    assert.equal(
      new Set(p.path.map((n) => n.symbol.id)).size,
      p.path.length,
      'cyclic workflow explanation',
    )
    assert.deepEqual(
      identity(g.symbol(p.mount.symbol)),
      identity(gold.audit.mounts[p.mount.data.path]),
    )
  }
  verifyAnswer(snapshot, hit, [input])
  return hit.pages
}

function check() {
  observe('mounts', mounts)
  observe('periods', () => checkPeriodEvidence(g, gold))
  for (const [id, row] of Object.entries(gold.flows))
    observe('flow:' + id, () => checkWorkflow(id, row))
  for (const [id, row] of rows) {
    observe('impact:' + id, () => propagation([id]))
    if (row.uses) observe('refs:' + id, () => references(row))
    for (const [other] of rows) observe('pair:' + id + '+' + other, () => propagation([id, other]))
  }
  for (const [page, list] of Object.entries(gold.components))
    observe('jsx:' + page, () => render(page, list))
  const all = rows.map(([key]) => key)
  observe('batch:forward', () => propagation(all))
  observe('batch:reverse', () => propagation(all.toReversed()))
  observe('batch:repeat', () =>
    propagation(['refundPrincipal', 'returnFreight', 'refundPrincipal']),
  )
  if (only) assert(Object.hasOwn(records, only), 'Missing mutation witness ' + only)
}

// A crashed test process is never counted as a rejected implementation.
try {
  check()
  console.log(JSON.stringify({ records }))
} catch (error) {
  if (!active || !(error instanceof assert.AssertionError)) throw error
  console.log(
    JSON.stringify({
      id: active,
      assertion: error.message.split('\n')[0],
      actual: error.actual,
      expected: error.expected,
    }),
  )
  process.exitCode = 1
}
