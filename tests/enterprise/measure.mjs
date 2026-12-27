// Read-only observer on the actual distribution. The revision callback is
// invoked after engine edge merging and before Core computes the content ID.
import { resolve, join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { distribution } from './distribution.mjs'

const [project, dest] = process.argv.slice(2)
const dir = resolve(dest)
mkdirSync(dir)
const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const { javascript, buildWith, reactRoutes } = await import(
  pathToFileURL(join(dirname(cli), 'build.js')).href
)
const started = performance.now()
const metrics = () => ({
  elapsedMs: Math.round(performance.now() - started),
  peakKiB: process.resourceUsage().maxRSS,
})
const report = { cli, root: resolve(project), node: process.version, stage: 'parse' }
function save() {
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
}
let draft
let count = 0
const adapter = {
  ...javascript,
  analyzeFile(...args) {
    if (++count % 256 === 0) console.log(count, 'files', metrics())
    return javascript.analyzeFile(...args)
  },
  link(input, modules) {
    report.parseAndResolve = metrics()
    report.stage = 'link'
    save()
    javascript.link(input, modules)
    draft = input
  },
}
const observe = {
  observe() {},
  finish() {
    report.merged = metrics()
    report.stage = 'measure'
    save()
    report.graph = distribution(draft)
    draft = undefined
    const { symbols, edges, total, reachable } = report.graph
    console.log('merged', metrics(), { symbols, edges, total, reachable })
    report.measured = metrics()
    report.stage = 'finalize'
    save()
    return null
  },
}
save()
try {
  const { snapshot, parseMs, linkMs } = buildWith(adapter, resolve(project), ['.'], observe, [
    reactRoutes(),
  ])
  report.built = { ...metrics(), parseMs, linkMs }
  report.stage = 'write'
  save()
  const json = JSON.stringify(snapshot)
  writeFileSync(join(dir, 'graph.json'), json, { flag: 'wx' })
  report.characters = json.length
  assert.equal(snapshot.symbols.length, report.graph.symbols)
  assert.equal(snapshot.edges.length, report.graph.edges)
  report.stage = 'written'
  console.log(report.stage, metrics())
} catch (e) {
  report.failure = String(e.stack)
  throw e
} finally {
  report.finished = metrics()
  save()
}
