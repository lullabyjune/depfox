import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const sdk = (name) => import(pathToFileURL(join(dirname(cli), name + '.js')).href)
const { parse } = await sdk('index')
const { replay } = await sdk('consumers/impact')
const read = (path) => fs.readFileSync(path, 'utf8')
const rates = 'packages/pricing/src/rates.ts'
const queue = 'apps/desk/src/pickup.ts'
const web = 'apps/web/src/order.tsx'
const desk = 'apps/desk/src/order.tsx'
const order = 'apps/web/src/routes.tsx:3:/order'
const counter = 'apps/desk/src/routes.tsx:3:/order'
const retry = 'apps/desk/src/routes.tsx:4:/recovery'
const shipping = 'apps/web/src/routes.tsx:4:/shipping'
const reserve = 'apps/desk/src/routes.tsx:5:/reserve'

// Hand-audited from the versioned fixture. Each row names a declaration and
// the actual action/mount sites reached from it. Same keys and URLs do not imply
// that the adjacent Historical (/order), Audit or cancel actions were touched.
const submit = [web, 3, 'order.submit', '提交订单', 'submit']
const deskSubmit = [desk, 3, 'order.submit', '柜台提交订单', 'submit']
const recover = [desk, 5, 'order.retry', '重新结算', 'recover']
const quote = [web, 5, 'order.quote', '试算运费', 'delivery']
const hold = [desk, 7, 'order.hold', '冻结保证金', 'freeze']
const manual = [queue, 1, 'pickup.enqueue', '加入取件队列', 'enqueue']
const rate = (line, start, actions, mounts) => ({
  file: rates,
  line,
  end: line,
  start,
  actions,
  mounts,
})
const value = rate(1, 'subtotal', [deskSubmit, recover, submit], [counter, retry, order])
const fee = rate(3, 'freight', [quote], [order, shipping])
const deposit = rate(5, 'reserve', [hold], [reserve])
// The untracked file contains a tag on line 1, then executable code on line 2.
const add = { file: queue, line: 2, end: 2, start: 'enqueue', actions: [manual], mounts: [] }
const label = {
  key: 'pickup.enqueue',
  name: '加入取件队列',
  declaration: 'enqueue',
  line: 1,
  end: 1,
}

function git(root, ...args) {
  const options = [
    'user.name=Orders',
    'user.email=fixture@example.invalid',
    'core.autocrlf=false',
    'core.hooksPath=' + join(root, 'no-hooks'),
    'commit.gpgSign=false',
  ].flatMap((entry) => ['-c', entry])
  return execFileSync('git', [...options, ...args], { cwd: root, encoding: 'utf8' }).trim()
}
function commit(root, name) {
  git(root, 'add', '.')
  git(root, 'commit', '-qm', name)
  return git(root, 'rev-parse', 'HEAD')
}
function fixture(t) {
  const work = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'depfox-orders-'))
  t.after(() => {
    assert.equal(fs.realpathSync(work), work)
    fs.rmSync(work, { recursive: true, maxRetries: 3 })
  })
  const root = join(work, 'orders 系统')
  // Node 22 on Windows can transcode non-ASCII cpSync destinations. The
  // rename preserves the original spelling for Git and every CLI invocation.
  const staged = join(work, 'original')
  fs.cpSync('samples/m15/orders', staged, { recursive: true })
  fs.renameSync(staged, root)
  const path = join(root, rates)
  function edit(before, after) {
    const source = read(path)
    assert.equal(source.split(before).length, 2)
    fs.writeFileSync(path, source.replace(before, after))
  }
  git(root, 'init', '-q', '-b', 'master')
  const fork = commit(root, 'original orders')
  edit('value * 0.1', 'value * 0.2')
  const upstream = commit(root, 'master: tax only')
  git(root, 'switch', '-qc', 'feat', fork)
  edit('quantity * 100', 'quantity * 120')
  edit('value * 0.1', 'value * 0.3')
  commit(root, 'price and temporary audit rate')
  edit('value * 0.3', 'value * 0.1')
  edit('quantity * 5', 'quantity * 6')
  const head = commit(root, 'freight, undo temporary rate')
  edit('quantity * 120', 'quantity * 100')
  git(root, 'add', rates)
  edit('() => 20', '() => 25')
  fs.writeFileSync(
    join(root, queue),
    '/** @feat pickup.enqueue 加入取件队列 */\nexport const enqueue = () => true\n',
  )
  return { work, root, nested: join(root, 'apps/web/src'), fork, upstream, head }
}
function run(cwd, ...args) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    maxBuffer: 8 * 1024 * 1024,
  })
}
const impact = (dir, ...args) => JSON.parse(run(dir, 'consume', 'impact', ...args))
const unique = (values) => [...new Set(values)].sort()
const ids = (values) => unique(values.map((a) => a[2]))
const urls = (values) => unique(values.map((m) => m.split(':')[2]))
function checkPath(p, start) {
  assert.equal(p.path[0].symbol.name, start)
  assert.equal(p.path[0].symbol.id, p.root)
  assert.equal(p.path[0].via, null)
  const chain = p.path.map((item) => item.symbol.name)
  assert.equal(new Set(chain).size, chain.length)
  for (let i = 1; i < p.path.length; i++) {
    const { symbol, via } = p.path[i]
    assert.equal(via.source, p.path[i - 1].symbol.id)
    assert.equal(via.owner, symbol.id)
    assert.equal(via.file, symbol.file)
    const line = read(join('samples/m15/orders', via.file)).split(/\r?\n/)[via.line - 1]
    assert(line.includes(via.local))
  }
  if (start === 'subtotal') {
    assert(['gross', 'net'].includes(chain[1]))
    assert.equal(chain[2], 'settle')
    assert.equal(p.path[1].via.local, 'price')
    assert.equal(p.path[1].via.binding.imported, 'subtotal')
  }
}
function check(result, rows) {
  assert.equal(result.status, 'matched')
  assert.deepEqual(result.diagnostics, [])
  const metadata = [{ file: queue, before: [], after: [label], only: false }]
  assert.deepEqual(result.changes.metadata, rows.includes(add) ? metadata : undefined)
  assert.deepEqual(result.features, ids(rows.flatMap((r) => r.actions)))
  assert.deepEqual(result.pages, urls(rows.flatMap((r) => r.mounts)))
  assert.deepEqual(
    result.origins.map((o) => o.input),
    rows.map(({ file, line, end }) => ({ file, line, end })),
  )
  assert.equal(result.featurePaths.length, rows.flatMap((r) => r.actions).length)
  assert.equal(result.paths.length, rows.flatMap((r) => r.mounts).length)
  for (const [i, { actions, mounts, start }] of rows.entries()) {
    const o = result.origins[i]
    assert.equal(o.status, 'matched')
    assert.deepEqual(o.features, ids(actions))
    assert.deepEqual(o.pages, urls(mounts))
    const features = o.featurePathIds.map((id) => result.featurePaths[id])
    assert.deepEqual(
      features
        .map(({ feature: f, path }) => [
          f.file,
          f.line,
          f.data.key,
          f.data.name,
          path.at(-1).symbol.name,
        ])
        .sort(),
      [...actions].sort(),
    )
    const paths = o.pathIds.map((id) => result.paths[id])
    assert.deepEqual(
      paths.map(({ mount: m }) => [m.file, m.line, m.data.path].join(':')).sort(),
      [...mounts].sort(),
    )
    for (const p of [...features, ...paths]) checkPath(p, start)
  }
  assert(
    !result.symbols.some((s) =>
      ['receipt', 'cancel', 'Historical', 'Audit', 'auditTax'].includes(s.name),
    ),
  )
}
function report(file) {
  const match = read(file).match(
    /<script type="application\/json" id="report">([\s\S]*?)<\/script>/,
  )
  assert(match)
  return JSON.parse(match[1])
}
function checkExports(hit, dir) {
  const json = JSON.parse(read(join(dir, 'impact.json')))
  assert.deepEqual(json, hit)
  for (const file of ['impact.html', 'graph.html']) {
    const data = report(join(dir, file))
    assert.deepEqual(data.impact, json)
    assert.equal(data.graph.snapshotId, hit.snapshotId)
  }
  const text = read(join(dir, 'impact.txt'))
  const labels = [submit, deskSubmit, recover, quote].map(
    ([file, line, key, name]) => key + ' · ' + name + ' · ' + file + ':' + line,
  )
  for (const id of [counter, order, retry, shipping]) {
    const [file, line, url] = id.split(':')
    assert(text.includes(url + ' · ' + file + ':' + line), id)
  }
  for (const part of [hit.snapshotId, hit.query.id, ...labels, rates + ':1', rates + ':3'])
    assert(text.includes(part), part)
  assert(!text.includes('撤销订单'))
  const graph = report(join(dir, 'graph.html')).graph
  const byName = (name) => graph.symbols.find((s) => s.name === name).id
  for (const [left, right] of [
    ['subtotal', 'net'],
    ['subtotal', 'gross'],
    ['net', 'settle'],
    ['gross', 'settle'],
    ['settle', 'retry'],
    ['retry', 'settle'],
  ]) {
    assert(
      graph.edges.some((edge) => edge.from === byName(left) && edge.to === byName(right)),
      left + ' -> ' + right,
    )
  }
}
function crossCheck(hit, dir, out, ...ref) {
  run(dir, 'snapshot', ...ref, '-o', out)
  const graph = parse(read(out))
  assert.equal(graph.meta.schemaVersion, 5)
  assert.equal(graph.meta.snapshotId, hit.snapshotId)
  const { query, ...answer } = hit
  assert.equal(query.consumer, 'impact')
  assert.deepEqual(replay(graph, hit.changes), answer)
  return graph
}

test('X01 · pricing reaches both order desks through forwarding, settlement and retry', (t) => {
  const { work, root, nested, upstream, fork, head } = fixture(t)
  const branch = impact(root, '--base', 'master')
  check(branch, [value, fee])
  assert.deepEqual(
    [branch.changes.base, branch.changes.mergeBase, branch.changes.head],
    [upstream, fork, head],
  )
  assert.equal(branch.source.kind, 'commit')
  run(
    nested,
    'consume',
    'impact',
    '--base',
    'master',
    '--format',
    'html',
    '-o',
    join(work, 'impact.html'),
    '--json-out',
    join(work, 'impact.json'),
    '--text-out',
    join(work, 'impact.txt'),
    '--graph-out',
    join(work, 'graph.html'),
  )
  checkExports(branch, work)
  const fixed = crossCheck(branch, nested, join(work, 'commit.json'), '--ref', 'HEAD')
  const bare = impact(nested)
  check(bare, [add, value, deposit])
  const combined = impact(root, '--base', 'master', '--worktree')
  check(combined, [add, fee, deposit])
  assert.deepEqual(combined, impact(nested, '--base', 'master', '--worktree'))
  assert.equal(combined.source.kind, 'workspace')
  assert.equal(combined.snapshotId, bare.snapshotId)
  assert.notEqual(combined.query.id, bare.query.id)
  const current = crossCheck(combined, root, join(work, 'current.json'))
  assert.throws(() => replay(fixed, bare.changes), /mismatch/)
  assert.throws(() => replay(current, branch.changes), /mismatch/)
})

test('X02 · scoping excludes a real sibling mount and exposes missing package evidence', (t) => {
  const { root } = fixture(t)
  const partial = impact(
    root,
    '--base',
    'master',
    '--scope',
    'apps/web',
    '--scope',
    'packages/pricing',
  )
  check(partial, [{ ...value, actions: [submit], mounts: [order] }, fee])
  assert(!partial.symbols.some((s) => s.file.startsWith('apps/desk/')))
  const missing = impact(root, '--base', 'master', '--scope', 'apps/web')
  assert.equal(missing.status, 'incomplete')
  assert.deepEqual(missing.pages, [])
  assert.deepEqual(missing.features, [])
  assert.deepEqual(
    missing.changes.diagnostics.map((d) => [d.code, d.file]),
    [['outside-snapshot', rates]],
  )
  assert(
    missing.graphDiagnostics.some(
      (d) => d.file === web && d.line === 1 && d.code === 'excluded-request',
    ),
  )
})
