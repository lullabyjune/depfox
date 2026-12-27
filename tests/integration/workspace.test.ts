import { test, expectValue, expectFailure } from '../contracts/scenario.mjs'
import { parse, provide, consume } from '../../packages/cli/src/index.ts'
import { replay } from '@depfox/consumer-impact'
import assert from 'node:assert/strict'
import { git, commit, branch } from './workspace-fixture.ts'
import { join } from 'node:path'
import { writeFileSync, readFileSync, cpSync } from 'node:fs'
import {
  build,
  diff,
  impact,
  refs,
  isolated,
  temporary,
  sample,
  replace,
  invoke,
} from '../helpers.ts'
import expected from '../../samples/workspace-ui/expected.json' with { type: 'json' }

const { file, symbol, line, pages } = expected
await test('R03 · a package-only commit reaches exactly two apps, with offline replay', () => {
  const { root, base } = branch()
  replace(root, file, '{label}', '{label.toUpperCase()}')
  const head = commit(root)
  const s = build(root).file
  const out = join(temporary(), 'changes.json')
  const hit = diff(root, s, '--out', out)
  assert.deepEqual(hit.pages, pages)
  assert.deepEqual(hit.diagnostics, [])
  expectValue('git.mergeBase', hit.changes, {
    schemaVersion: 4,
    base,
    mergeBase: base,
    head,
    snapshotId: hit.snapshotId,
    worktree: false,
    selectors: [{ file, line, end: line }],
    diagnostics: [],
  })
  assert.deepEqual(hit.paths, impact(s, file, line).paths)
  assert.deepEqual(hit.paths, impact(s, file, symbol).paths)
  assert.deepEqual(hit.paths, impact(s, 'packages/ui/index.ts', 'Button').paths)
  expectValue(
    'resolve.package',
    hit.direct.map((r) => [r.file, r.line]),
    expected.uses,
  )
  assert.deepEqual(
    hit.paths.map((p) => p.path[1]?.via?.line),
    [2, 2],
  )
  assert.deepEqual(isolated(s, out)('impact', '--changes', 'changes.json'), hit)
  assert.throws(() => diff(root, s, '--head', base), /revision mismatch/)
  const limited = build(root, '--scope', 'apps/admin', '--scope', 'packages/ui').file
  assert.deepEqual(impact(limited, file, symbol).pages, ['/orders'])
  assert.equal(refs(limited, 'apps/shop/app.tsx', 'Catalog').status, 'out-of-scope')
  expectFailure(
    'replay.mismatch',
    () => invoke('impact', '--snapshot', limited, '--changes', out),
    /mismatch/,
  )
})

await test('DepFox resolves its own workspace package entry and reports dynamic imports', () => {
  const { file: s } = build('.', '--scope', 'packages')
  const uses = refs(s, 'packages/core/src/index.ts', 'parse')
  expectValue(
    'resolve.package',
    uses.direct.some((r) => r.file === 'packages/cli/src/depfox.ts' && r.ownerName === 'main'),
    true,
  )
  expectValue(
    'unknown.locations',
    uses.diagnostics.some(
      (d) =>
        d.file === 'packages/cli/src/depfox.ts' &&
        d.code === 'unsupported' &&
        d.message === 'Dynamic import',
    ),
    true,
  )
  assert(
    uses.diagnostics.some(
      (d) => d.file === 'packages/cli/src/depfox.ts' && d.code === 'unsupported',
    ),
  )
  assert(!uses.diagnostics.some((d) => d.code === 'unresolved-request'))
})

await test('R03 · missing entry retains request and location, never guesses an origin', () => {
  const root = sample('workspace-ui')
  writeFileSync(join(root, 'packages/ui/package.json'), '{"name":"@example/ui"}')
  const result = refs(build(root).file, file, symbol)
  assert.equal(result.status, 'incomplete')
  expectValue('resolve.package', result.direct, [])
  expectValue(
    'diagnostic.sites',
    result.diagnostics.map((d) => [d.file, d.line, d.message]),
    expected.uses.map(([file]) => [file, 1, '@example/ui']),
  )
})

await test('R10 · zero-length new range maps through old function, complete deletion needs history', () => {
  const { root, base } = branch()
  replace(root, file, "  const description = 'order'\n", '')
  commit(root)
  const hit = diff(root, build(root).file, '--base', base)
  assert.deepEqual(hit.pages, pages)
  expectValue('git.deletion', hit.changes.selectors, [{ file, name: symbol, mode: 'declaration' }])
  const prior = hit.changes.history![0]!
  assert(prior.mapped)
  assert.equal(prior.reason, 'surviving-declaration')
  assert.equal(prior.name, symbol)
  assert.equal(prior.line, prior.end)
  assert(prior.declaration.line < prior.line && prior.declaration.end > prior.end)
  replace(root, file, 'export function Badge() { return <span /> }\n', '')
  commit(root)
  const missing = diff(root, build(root).file, '--base', 'HEAD~1')
  assert.deepEqual(missing.pages, [])
  assert.deepEqual(missing.origins, [])
  assert(
    missing.diagnostics.some((d) => d.code === 'missing-history' && d.message.includes('Badge')),
  )
  assert.equal(missing.status, 'incomplete')
})

await test('A6 · old declaration and unrelated replacement in one hunk retain separate evidence', () => {
  const { root } = branch()
  const module = 'packages/ui/values.ts'
  writeFileSync(join(root, module), 'export const Old=1\nexport const B=1\n')
  const base = commit(root)
  writeFileSync(join(root, module), 'export const B=2\n')
  commit(root)
  const { file: s } = build(root)
  const out = join(temporary(), 'inputs.json')
  const hit = diff(root, s, '--base', base, '--out', out)
  assert.deepEqual(hit.changes.selectors, [{ file: module, line: 1, end: 1 }])
  const prior = hit.changes.history![0]!
  assert.equal(prior.name, 'Old')
  expectValue('git.deletion', prior.reason, 'missing-declaration')
  assert.deepEqual(prior.declaration, { line: 1, end: 1 })
  assert(hit.diagnostics.some((d) => d.code === 'missing-history' && d.message.includes('Old')))
  assert.equal(hit.status, 'incomplete')
  assert.deepEqual(isolated(s, out)('impact', '--changes', 'changes.json'), hit)
})

await test('A6 · ignored files and ignored manifests must not attest to a clean HEAD', () => {
  const { root } = branch()
  writeFileSync(join(root, '.gitignore'), 'apps/shop/Generated.tsx\napps/shop/package.json\n')
  const revision = commit(root)
  expectValue('git.revision', build(root).summary.meta.revision, revision)
  writeFileSync(join(root, 'apps/shop/package.json'), '{"name":"new-app"}')
  expectValue('git.revision', build(root).summary.meta.revision, null)
  const ignored = branch().root
  writeFileSync(join(ignored, '.gitignore'), 'apps/shop/Generated.tsx\n')
  commit(ignored)
  writeFileSync(
    join(ignored, 'apps/shop/Generated.tsx'),
    "import {Button} from '@example/ui'\nexport const Late=()=> <Button/>",
  )
  const graph = build(ignored)
  expectValue('git.revision', graph.summary.meta.revision, null)
  assert.throws(() => diff(ignored, graph.file), /Snapshot revision mismatch/)
})

await test('A6 · file rename and broken old source leave historical diagnostics', () => {
  const { root } = branch()
  const damaged = 'packages/ui/old.ts'
  writeFileSync(join(root, damaged), 'export const bad=;\nexport const okay=1\n')
  const base = commit(root)
  git(root, 'mv', 'apps/shop/app.tsx', 'apps/shop/renamed.tsx')
  writeFileSync(join(root, damaged), 'export const okay=1\n')
  commit(root)
  const hit = diff(root, build(root).file, '--base', base)
  expectValue(
    'git.rename',
    hit.diagnostics
      .filter((d) => ['renamed', 'old-parse-error'].includes(d.code))
      .map((d) => d.code)
      .sort(),
    ['old-parse-error', 'renamed'],
  )
  assert(hit.diagnostics.some((d) => d.code === 'renamed' && d.message.includes('renamed.tsx')))
  assert(hit.diagnostics.some((d) => d.file === damaged && d.code === 'old-parse-error'))
})

await test('A7 · resolve only proven workspace roots and retain entry evidence', () => {
  const root = sample('workspace-ui')
  const g = build(root).file
  const s = JSON.parse(readFileSync(g, 'utf8')) as {
    requests: { specifier: string; packageRoot: string; entryField: string }[]
  }
  const requests = s.requests.filter((r) => r.specifier === '@example/ui')
  assert.equal(requests.length, 2)
  for (const r of requests) {
    assert.equal(r.packageRoot, 'packages/ui')
    expectValue('resolve.package', r.entryField, 'exports[.]')
  }
})

await test('A7 · unrelated manifests, ambiguous names and denied root exports stay unlinked', () => {
  for (const problem of ['non-member', 'ambiguous', 'subpaths-only']) {
    const root = sample('workspace-ui')
    if (problem === 'non-member')
      writeFileSync(join(root, 'package.json'), '{"workspaces":["apps/*"]}')
    if (problem === 'ambiguous')
      cpSync(join(root, 'packages/ui'), join(root, 'packages/duplicate'), { recursive: true })
    if (problem === 'subpaths-only')
      writeFileSync(
        join(root, 'packages/ui/package.json'),
        JSON.stringify({
          name: '@example/ui',
          exports: { './badge': './index.ts' },
          main: './index.ts',
        }),
      )
    const graph = build(root).file
    const hit = refs(graph, file, symbol)
    const request = parse(readFileSync(graph, 'utf8')).snapshot.requests.find(
      (row) => row.specifier === '@example/ui',
    )!
    const reasons = new Map([
      ['non-member', 'unproven-package'],
      ['ambiguous', 'ambiguous-workspace-member'],
      ['subpaths-only', 'no-static-root-entry'],
    ])
    expectValue('resolve.package', request.reason, reasons.get(problem))
    assert.deepEqual(hit.direct, [], problem)
    assert.equal(hit.status, 'incomplete')
    assert(hit.diagnostics.some((d) => d.file === 'apps/shop/app.tsx' && d.line === 1))
  }
})

await test('B6 · a memory provider and a Git diff enter the same impact consumer', () => {
  const { root, base } = branch()
  replace(root, file, '{label}', '{label.toUpperCase()}')
  const head = commit(root)
  const snapshot = build(root).file
  const graph = parse(readFileSync(snapshot, 'utf8'))
  const gitInput = diff(root, snapshot)
  const log: string[] = []
  const skip = {
    id: 'unused',
    source: 'not-selected',
    create: (): never => {
      throw new Error('unexpected load')
    },
  }
  const changes = provide(
    graph,
    [
      skip,
      {
        id: 'local',
        source: 'memory',
        create: () => ({
          provide() {
            return {
              schemaVersion: 4 as const,
              snapshotId: graph.meta.snapshotId,
              base,
              mergeBase: base,
              head,
              worktree: false as const,
              selectors: [{ file, line, end: line }],
              diagnostics: [],
            }
          },
        }),
        dispose: () => log.push('provider'),
      },
    ],
    'local',
    undefined,
  )
  const hit = consume(
    graph,
    [
      skip,
      {
        id: 'local',
        source: 'impact',
        create: () => ({ run: replay }),
        dispose: () => log.push('consumer'),
      },
    ],
    'local',
    changes,
  )
  expectValue('replay.providers', hit.pages, pages)
  expectValue('replay.providers', hit, gitInput)
  assert.deepEqual(log, ['provider', 'consumer'])
})
