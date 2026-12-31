import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { open, finalize } from '@depfox/core'
import { locate } from '@depfox/query'
import { propagate } from '../../packages/consumers/impact/src/propagate.ts'

type Scenario = { roots: number; mounts: number; unrelated: number }
const tail = 128
const at = { file: 'shared.tsx', line: 1, end: 1 }
function fixture({ roots, mounts, unrelated }: Scenario) {
  const page = roots + tail
  const files = [{ file: at.file, lines: 1, packageRoot: null, hash: 'sample' }]
  const symbols = Array.from({ length: page + 2 }, (_, id) => ({
    ...at,
    id,
    name: 'Node' + id,
    kind: 'variable',
  }))
  for (let i = 0; i < unrelated; i++) {
    const file = 'unused/' + i + '.ts'
    files.push({ file, lines: 1, packageRoot: null, hash: 'sample' })
    symbols.push({ ...at, file, id: symbols.length, name: 'Unrelated', kind: 'variable' })
  }
  return open(
    finalize({
      packages: [],
      meta: {
        schemaVersion: 5,
        source: { kind: 'workspace', head: null, prefix: '.', contentId: 'fixture' },
        analysis: { analyzer: 'fixture', language: 'test', plugins: [] },
        snapshotId: 'pending',
        revision: null,
        target: 'default',
        roots: ['.'],
        excluded: [],
        plugins: ['synthetic'],
      },
      files,
      symbols,
      ...relationships(roots, mounts, page),
      anchors: [],
      requests: [],
      links: [],
      exports: [],
      imports: [],
      diagnostics: [],
    }),
  )
}

function relationships(roots: number, mounts: number, page: number) {
  const references = []
  const facts = []
  for (let i = 0; i < page; i++) {
    references.push({
      ...at,
      id: i,
      owner: Math.max(roots, i + 1),
      source: i,
      local: 'Node' + i,
      usage: 'read',
      via: null,
    })
  }
  for (let i = 0; i < mounts; i++) {
    const id = page + i
    references.push({
      ...at,
      id,
      owner: page + 1,
      source: page,
      local: 'Node' + page,
      usage: 'jsx',
      via: null,
    })
    facts.push({
      ...at,
      kind: 'web.mount',
      contract: 'web.mount@1',
      producer: 'synthetic',
      symbol: page,
      evidence: id,
      data: { path: '/page/' + i },
    })
  }
  const edges = references.slice(0, page).map((r) => ({
    from: r.source,
    to: r.owner,
    rules: [{ evidence: r.id, target: 'default', precision: 'declaration' }],
  }))
  edges.push({
    from: page,
    to: page + 1,
    rules: facts.map((f) => ({
      evidence: f.evidence,
      target: 'default',
      precision: 'declaration',
    })),
  })
  return { references, edges, facts }
}

// A valid explanation starts at exactly one selected root, follows the
// complete common tail, then terminates at each mount, including duplicates
// of the same page symbol. Compare to this model outside the timed section.
function verifyRoutes(
  scenario: Scenario,
  results: ReturnType<typeof propagate>['result'][],
  joint: boolean,
) {
  const ids = Array.from({ length: scenario.roots }, (_, i) => i)
  const chain = Array.from({ length: tail + 1 }, (_, i) => scenario.roots + i)
  const urls = Array.from({ length: scenario.mounts }, (_, i) => '/page/' + i).sort()
  assert.equal(results.length, joint ? 1 : ids.length)
  for (const [index, result] of results.entries()) {
    const roots = joint ? ids : [index]
    assert.deepEqual(result.pages, urls)
    const expected = roots.flatMap((root) => urls.map((url) => [root, url]))
    assert.deepEqual(
      result.paths.map((p) => [Number(p.root), p.mount.data.path]).sort(),
      expected.sort(),
    )
    for (const p of result.paths) {
      const nodes = [Number(p.root), ...chain]
      assert.equal(p.mount.symbol, scenario.roots + tail)
      assert.deepEqual(
        p.path.map((s) => s.symbol.id),
        nodes,
      )
      assert.deepEqual(
        p.path.slice(1).map((s) => s.via?.id),
        nodes.slice(0, -1),
      )
    }
  }
}

function measure(scenario: Scenario, joint: boolean) {
  const graph = fixture(scenario)
  const selectors = Array.from({ length: scenario.roots }, (_, i) => ({
    file: at.file,
    name: 'Node' + i,
  }))
  const inputs = joint ? [selectors] : selectors.map((selector) => [selector])
  const sets = inputs.map((batch) => locate(graph, batch).roots)
  const unique = new Set<number>()
  const pages = new Set<string>()
  const counts = { expanded: 0, edges: 0, rules: 0, paths: 0 }
  const time = { walk: 0, explain: 0 }
  const digest = createHash('sha256')
  const runs = sets.map((roots) => {
    let start = performance.now()
    return propagate(graph, roots, (stage) => {
      time[stage] += performance.now() - start
      start = performance.now()
    }).result
  })
  const peakKiB = process.resourceUsage().maxRSS
  verifyRoutes(scenario, runs, joint)
  for (const result of runs) {
    for (const s of result.symbols) unique.add(s.id)
    for (const page of result.pages) pages.add(page)
    counts.expanded += result.stats.states
    counts.edges += result.stats.edges
    counts.rules += result.stats.rules
    counts.paths += result.stats.paths
    for (const p of result.paths) {
      digest.update(
        JSON.stringify([p.root, p.mount.data.path, p.path.map((s) => [s.symbol.id, s.via?.id])]),
      )
    }
  }
  assert.equal(unique.size, scenario.roots + tail + 1)
  assert.equal(counts.paths, scenario.roots * scenario.mounts)
  return {
    unique: unique.size,
    ...counts,
    walkMs: +time.walk.toFixed(3),
    explainMs: +time.explain.toFixed(3),
    peakKiB,
    proof: digest.update(JSON.stringify([...pages].sort())).digest('hex'),
  }
}

// Every observation has a fresh process. Peak RSS includes the fixture and the
// returned paths. The clock covers only propagation and explanation.
function worker(scenario: Scenario, mode: 'separate' | 'joint') {
  const args = ['--import', 'tsx', fileURLToPath(import.meta.url), JSON.stringify(scenario), mode]
  return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' })) as ReturnType<
    typeof measure
  >
}
type Observation = ReturnType<typeof measure>
function summarize(runs: Observation[]) {
  const first = runs[0]!
  for (const run of runs) assert.equal(run.proof, first.proof)
  const median = (key: 'walkMs' | 'explainMs' | 'peakKiB') =>
    runs.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]!
  return {
    ...first,
    walkMs: median('walkMs'),
    explainMs: median('explainMs'),
    peakKiB: median('peakKiB'),
  }
}

function compareBatches(scenario: Scenario) {
  const separate: Observation[] = []
  const joint: Observation[] = []
  for (let i = 0; i < 5; i++) {
    if (i % 2 === 0) separate.push(worker(scenario, 'separate'))
    const batch = worker(scenario, 'joint')
    joint.push(batch)
    if (i % 2 === 1) separate.push(worker(scenario, 'separate'))
    assert.equal(batch.proof, separate[i]!.proof)
    assert.equal(batch.expanded, batch.unique)
    assert.equal(batch.edges, scenario.roots + tail + 1)
  }
  return { scenario, separate: summarize(separate), joint: summarize(joint) }
}
function compare() {
  for (const scenario of [
    { roots: 1, mounts: 1, unrelated: 0 },
    { roots: 32, mounts: 1, unrelated: 0 },
    { roots: 32, mounts: 16, unrelated: 0 },
    { roots: 32, mounts: 16, unrelated: 1000 },
  ]) {
    console.log(JSON.stringify(compareBatches(scenario)))
  }
}
function main() {
  const input = process.argv[2]
  if (!input) return compare()
  console.log(JSON.stringify(measure(JSON.parse(input) as Scenario, process.argv[3] === 'joint')))
}
main()
