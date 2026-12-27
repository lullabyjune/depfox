// A fresh process is given read access to the snapshot, the read-only
// distribution entry points and these invariants only. No business sources.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { assessAmount } from './amount-contract.mjs'
import { verifyAnswer } from '../contracts/evidence.mjs'
const [dist, file] = process.argv.slice(2)
const expected = JSON.parse(readFileSync(0, 'utf8'))
const load = (entry) => import(pathToFileURL(join(dist, entry + '.js')).href)
const { parse } = await load('index')
const { impact } = await load('consumers/impact')
const { refs } = await load('consumers/refs')
const { components } = await load('consumers/components')
const start = performance.now()
const graph = parse(readFileSync(file, 'utf8'))
const started = performance.now()
const { snapshot } = graph
assert.deepEqual(graph.diagnostics, [])
const choose = (file, name) => ({ file: 'packages/' + file, name, mode: 'declaration' })
const detail = choose('order/detail.ts', 'useOrderDetail')
const money = choose('kit/amount.tsx', 'Money')
const wanted = expected.declaration
const fieldsByFile = new Map(
  expected.fields.flatMap(({ owners, files }) => files.map((path) => [path, owners])),
)
const report = {
  openedMs: Math.round(started - start),
  symbols: snapshot.symbols.length,
  edges: snapshot.edges.length,
  contracts: [],
  fields: { diamonds: 0, origins: 0, references: 0, edges: 0 },
  business: [],
  edits: [],
  precisionGaps: [],
}

function checkImpact(inputs, answers) {
  const hit = impact(graph, inputs)
  verifyAnswer(snapshot, hit, inputs)
  assert(
    hit.diagnostics.every((d) => d.code === 'member-widened'),
    'Unexpected analysis gap',
  )
  assert.equal(hit.status, hit.diagnostics.length ? 'incomplete' : 'matched')
  assert.deepEqual(hit.pages, [...new Set(answers.flat())].sort())
  assert.deepEqual(
    hit.origins.map((o) => o.pages),
    answers,
  )
  for (const [i, input] of inputs.entries()) {
    const ids = hit.origins[i].ids
    assert.equal(ids.length, 1)
    const s = graph.symbol(ids[0])
    assert.deepEqual([s.file, s.name], [input.file, input.name])
    const paths = hit.paths.filter((p) => p.root === s.id)
    assert.deepEqual(paths.map((p) => p.mount.data.path).sort(), answers[i])
    for (const p of paths) {
      assert.equal(graph.symbol(p.mount.symbol).name, expected.routes[p.mount.data.path])
      assert.equal(new Set(p.path.map((n) => n.symbol.id)).size, p.path.length)
    }
  }
  return hit
}

function checkUses(input, names, lines, usage) {
  const hit = refs(graph, [input])
  verifyAnswer(snapshot, hit, [input])
  const actual = hit.direct.map((r) => [r.ownerName, r.file, r.line, r.usage])
  assert.deepEqual(
    actual.sort(),
    names.map((owner, i) => [owner, 'apps/customer/orders.tsx', lines[i], usage]).sort(),
  )
  report.business.push({ name: input.name, uses: actual })
}

function checkScreens() {
  const actual = graph
    .factsByKind('web.mount')
    .map((f) => [f.data.path, graph.symbol(f.symbol).name])
  assert.deepEqual(actual.sort(), Object.entries(expected.routes).sort())
  checkUses(detail, wanted.useOrderDetail, [6, 15, 20, 26, 32, 37, 43], 'call')
  checkUses(money, wanted.Money, [9, 16, 22, 22, 28, 38], 'jsx')
  const detailHit = checkImpact([detail], [wanted.orders])
  const wrapped = detailHit.paths.find((p) => p.mount.data.path === '/orders')
  assert.deepEqual(
    wrapped.path.map((n) => n.symbol.name),
    ['useOrderDetail', 'OrderDetail', 'SecuredOrder'],
  )
  for (const name of ['withPermission', 'withAudit']) {
    const hit = checkImpact([choose('kit/guards.tsx', name)], [wanted[name]])
    report.business.push({ name, pages: hit.pages })
  }
  const renders = ['/discount', '/fixed', '/orders', '/preview', '/summary']
  checkImpact([money, detail, money], [renders, wanted.orders, renders])
  for (const [url, names] of [
    ['/summary', ['Money', 'Money']],
    ['/audit', []],
    ['/discount', ['Money']],
  ]) {
    const hit = components(graph, url)
    verifyAnswer(snapshot, hit)
    assert.deepEqual(
      hit.direct.map((d) => d.component.name),
      names,
    )
    assert.equal(hit.status, names.length ? 'matched' : 'zero')
  }
}

function review(pkg, i, channel = 'direct') {
  const name = 'review' + String(i).padStart(3, '0')
  return choose(pkg + '/' + channel + '/' + name + '.js', name)
}

// Losing one arm of a diamond can leave the exact same pages reachable.
// Independently enumerate the inbound calls and compare both public indexes.
function checkCallers(pkg, channel, i, id) {
  const suffix = String(i).padStart(3, '0')
  const callers = [['packages/' + pkg + '/' + channel + '/book.js', 'submit' + suffix]]
  for (const n of [i + 1, i + 2]) {
    if (n >= 128) continue
    const caller = review(pkg, n, channel)
    callers.push([caller.file, caller.name])
  }
  if (channel === 'direct' && i % 16 === 15) {
    const lane = wanted.lanes.find((row) => row.packages.includes(pkg))
    const peer = lane.packages.find((name) => name !== pkg)
    for (const c of ['direct', ...expected.extraChannels]) {
      const caller = review(peer, i - 15, c)
      callers.push([caller.file, caller.name])
    }
  }
  const pair = (owner) => {
    const s = graph.symbol(owner)
    return [s.file, s.name]
  }
  const sites = graph.references(id).map((r) => {
    assert.equal(r.usage, 'call')
    assert.equal(r.source, id)
    return pair(r.owner)
  })
  assert.deepEqual(sites.sort(), callers.sort())
  assert.deepEqual(
    graph
      .outbound(id)
      .map((e) => pair(e.to))
      .sort(),
    callers,
  )
  return callers.length
}

// Compare every field operation against TypeScript's call sites. Two reads
// of hold() count twice as evidence but once as a propagation dependency.
function checkFields(input, pages) {
  const { file } = input
  const owners = fieldsByFile.get(file)
  const declarations = new Map(graph.declarations(file).map((s) => [s.name, s.id]))
  assert.equal(declarations.size, owners.length + 2, file)
  function target(id) {
    const s = graph.symbol(id)
    if (s.file === file) return s.name
    assert.equal(s.file, 'packages/workflow/index.js', file)
    return '@ops/workflow:' + s.name
  }
  function compare(name, names, usage) {
    const id = declarations.get(name)
    const sites = graph.uses(id).map((r) => {
      assert.equal(r.owner, id)
      assert.equal(r.usage, usage)
      return target(r.source)
    })
    const from = graph.inbound(id).map((e) => target(e.from))
    assert.deepEqual(sites.sort(), names, file + '#' + name)
    assert.deepEqual(from.sort(), [...new Set(names)], file + '#' + name)
    report.fields.references += sites.length
    report.fields.edges += from.length
  }
  const posts = []
  for (const [name, names] of owners) {
    compare(name, names, 'call')
    if (name.startsWith('post')) posts.push(name)
  }
  compare('actions', posts.sort(), 'read')
  report.fields.diamonds += posts.length
  const inputs = [owners[0], owners.at(-1)].map(([name]) => ({ ...input, name }))
  const hit = checkImpact(inputs, [pages, pages])
  for (const p of hit.paths) {
    const steps = p.path.map((n) => n.symbol)
    const table = steps.findIndex((s) => s.file === file && s.name === 'actions')
    assert(table > 0)
    assert.equal(steps[table + 1].name, input.name)
    assert.equal(steps[table + 1].file, file)
  }
  report.fields.origins += inputs.length
}

// Other channels import direct policies for disputes. A change inside one of
// them cannot propagate in reverse through that import into another package.
function checkChannel(pkg, channel, pages) {
  for (let i = 0; i < 128; i++) {
    const input = review(pkg, i, channel)
    const hit = checkImpact([input], [pages])
    const callers = checkCallers(pkg, channel, i, hit.origins[0].ids[0])
    checkFields(input, pages)
    report.contracts.push({ file: input.file, pages: hit.pages, callers, states: hit.stats.states })
  }
}
function checkFlows() {
  const batch = []
  for (const lane of wanted.lanes) {
    for (const pkg of lane.packages) {
      batch.push([review(pkg, 127), lane.consumers])
      checkChannel(pkg, 'direct', lane.consumers)
      for (const channel of expected.extraChannels) {
        checkChannel(pkg, channel, wanted.channelPages[pkg])
        batch.push([review(pkg, 127, channel), wanted.channelPages[pkg]])
      }
    }
  }
  for (const rows of [batch, batch.toReversed()])
    checkImpact(
      rows.map((r) => r[0]),
      rows.map((r) => r[1]),
    )
  const shared = choose('workflow/index.js', 'bounded')
  const hit = checkImpact([shared], [[...new Set(wanted.lanes.flatMap((l) => l.consumers))].sort()])
  report.hotspot = { ...hit.stats, pages: hit.pages }
}

function checkPrecision() {
  for (const scenario of expected.pureEdits) {
    const { name } = scenario
    const input = choose('order/pricing.ts', name)
    const hit = impact(graph, [input])
    verifyAnswer(snapshot, hit, [input])
    const result = assessAmount(hit, scenario)
    report.edits.push(result)
    if (result.extras.length || result.uncertain.length) report.precisionGaps.push(name)
  }
}
checkScreens()
checkFlows()
checkPrecision()
report.queryMs = Math.round(performance.now() - started)
report.peakKiB = process.resourceUsage().maxRSS
console.log(JSON.stringify(report))
