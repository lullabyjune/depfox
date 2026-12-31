import { existsSync } from 'node:fs'
import { isolatedReplay, semantic } from '../contracts/replay.mjs'
import { verifyAnswer } from '../contracts/evidence.mjs'
// Run against the selected distribution, including the JavaScript entry points.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const cli = resolve(process.env.DEPFOX_CLI ?? 'packages/cli/dist/depfox.js')
const load = (path) => import(pathToFileURL(join(dirname(cli), path)).href)
export const { build, buildWith, javascript, reactRoutes } = await load('build.js')
export const { parse, open } = await load('index.js')
export const { impact } = await load('consumers/impact.js')
export const { refs, findReferences } = await load('consumers/refs.js')
export const { components } = await load('consumers/components.js')
const scratch = mkdtempSync(join(tmpdir(), 'depfox-m1-cases-'))
export const manifest = JSON.stringify({
  type: 'module',
  dependencies: { 'react-router-dom': '6.0.0' },
})
export function fixture(files) {
  const root = mkdtempSync(join(scratch, 'app-'))
  function write(file, text) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  write('package.json', manifest)
  for (const [path, text] of Object.entries(files)) write(path, text)
  const git = gitFor(root)
  function commit() {
    git('add', '.')
    git('commit', '-qm', 'fixture')
    return git('rev-parse', 'HEAD')
  }
  function initial() {
    git('init', '-q', '-b', 'main')
    return commit()
  }
  function snapshot(...scope) {
    const dir = mkdtempSync(join(scratch, 'offline-'))
    const graph = join(dir, 'graph.json')
    const cliCall = (...args) =>
      JSON.parse(execFileSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' }))
    const ranges = scope.flatMap((s) => ['--scope', resolve(root, s)])
    cliCall(
      'snapshot',
      '--root',
      root,
      '-o',
      graph,
      ...ranges,
      ...(existsSync(join(root, '.git')) ? ['--ref', 'HEAD'] : []),
    )
    const query = (name, ...args) => cliCall('consume', name, '--snapshot', graph, ...args)
    function diff(base) {
      const out = join(dir, 'changes.json')
      const result = semantic(
        cliCall('consume', 'impact', '--root', root, '--base', base, ...ranges),
      )
      writeFileSync(out, JSON.stringify(result.changes))
      const replay = isolatedReplay(cli, graph, out)
      assert.deepEqual(replay, result, 'branch and offline answers must agree')
      return result
    }
    const select = (file, kind, value) =>
      query('impact', '--file', file, '--' + kind, String(value))
    return { select, query, diff, read: () => parse(readFileSync(graph, 'utf8')) }
  }
  return { root, git, initial, write, commit, snapshot, graph: () => queries(snapshot()) }
}

function queries(snapshot) {
  const g = snapshot.read()
  function query(consumer, sel) {
    const result = consumer(g, [sel])
    verifyAnswer(g.snapshot, result, [sel])
    return result
  }
  const hit = (sel) => query(impact, sel)
  const uses = (sel) => query(refs, sel)
  const direct = (sel) => uses(sel).direct.map((r) => [r.file, r.line, r.ownerName, r.usage])
  return { hit, uses, direct, query: snapshot.query, diff: snapshot.diff }
}
function gitFor(root) {
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=DepFox Review',
        '-c',
        'user.email=review@local.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.autocrlf=false',
        ...args,
      ],
      { cwd: root, encoding: 'utf8' },
    ).trim()

  return git
}
