import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { GraphReader } from '@depfox/core'
import { screen, type Example } from '../../samples/esm-matrix/case.ts'
import { cli, temporary } from '../helpers.ts'

// All runtime imports must come from the selected package, including when
// DEPFOX_CLI points outside the workspace. Source imports provide types only.
function entry(file: string) {
  return pathToFileURL(join(dirname(cli), file + '.js')).href
}
const { parse } = (await import(entry('index'))) as typeof import('@depfox/core')
export const { impact } = (await import(
  entry('consumers/impact')
)) as typeof import('@depfox/consumer-impact')
export const { refs } = (await import(
  entry('consumers/refs')
)) as typeof import('@depfox/consumer-refs')
export const { components } = (await import(
  entry('consumers/components')
)) as typeof import('@depfox/consumer-components')

export const scratch = temporary()
const manifest = JSON.stringify({ type: 'module', dependencies: { 'react-router-dom': '6.0.0' } })

function writeFixture(root: string, c: Example) {
  const dir = join(root, c.id)
  mkdirSync(dir)
  for (const [file, source] of Object.entries(screen(c))) writeFileSync(join(dir, file), source)
}

// A broken static dependency invalidates the whole native module. Its execution
// cannot decide a static question about an unrelated, explicitly protected name.
function probe(root: string, cases: Example[]) {
  const valid = cases.filter((c) => !c.issues?.length)
  const inputs = valid.map(({ id, expected, read, tag }) => {
    const directory = join(root, id)
    writeFileSync(join(directory, 'native.mjs'), read + '; export const value=' + (tag ?? 'Render'))
    return { id, directory, origin: Array.isArray(expected) ? expected : null }
  })
  if (!inputs.length) return new Map<string, unknown>()
  const out = execFileSync(process.execPath, [join(import.meta.dirname, 'probe.mjs')], {
    encoding: 'utf8',
    input: JSON.stringify(inputs),
    env: { ...process.env, NODE_OPTIONS: '' },
  })
  const results = JSON.parse(out) as [string, unknown][]
  assert.deepEqual(
    results.map(([id]) => id),
    valid.map((c) => c.id),
  )
  return new Map(results)
}

export type Batch = {
  root: string
  snapshot: string
  graph?: GraphReader
  failure?: string
  native: Map<string, unknown>
}

function run(...args: string[]) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: scratch,
    encoding: 'utf8',
    stdio: 'pipe',
    maxBuffer: 16 * 1024 * 1024,
  })
}
export function cliImpact(snapshot: string, file: string, name: string) {
  return JSON.parse(
    run('impact', '--snapshot', snapshot, '--file', file, '--export', name),
  ) as ReturnType<typeof impact>
}

export function build(cases: Example[]): Batch {
  const dir = join(scratch, cases[0]!.id)
  const root = join(dir, 'app')
  const snapshot = join(dir, 'graph.json')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'package.json'), manifest)
  for (const c of cases) writeFixture(root, c)
  const batch: Batch = { root, snapshot, native: new Map() }
  try {
    run('build', '--root', root, '--out', snapshot)
    batch.graph = parse(readFileSync(snapshot, 'utf8'))
    const allowed = new Set(cases.map((c) => c.id))
    for (const issue of batch.graph.diagnostics)
      assert(
        allowed.has(issue.file.split('/')[0]!),
        'Unexpected diagnostic ' + JSON.stringify(issue),
      )
  } catch (error) {
    batch.failure = String(error)
  }
  batch.native = probe(root, cases)
  return batch
}

export function* batches(cases: Example[]) {
  const shared = cases.filter((c) => !c.isolated)
  for (let i = 0; i < shared.length; i += 36) yield shared.slice(i, i + 36)
  for (const c of cases) if (c.isolated) yield [c]
}
