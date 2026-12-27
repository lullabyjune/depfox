import assert from 'node:assert/strict'
import { test, expectValue } from '../contracts/scenario.mjs'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse, type ReadSnapshot } from '@depfox/core'
import type { BuildPlugin, Revision } from '@depfox/engine'
import { build, cli, impact, isolated, page, refs, replace, sample, temporary } from '../helpers.ts'

const sdk = (await import(
  pathToFileURL(join(dirname(cli), 'build.js')).href
)) as typeof import('../../packages/cli/src/build.ts')
const fixture = 'samples/routes-scope'
function scoped(root: string, ...files: string[]) {
  return build(root, ...files.flatMap((file) => ['--scope', file])).file
}

await test('V01 · a local alias only used to mount a page preserves the downstream route', () => {
  const file = 'alias.tsx'
  const graph = scoped(fixture, file)
  const result = impact(graph, file, 'Button')
  assert.equal(result.status, 'matched')
  expectValue('mount.pages', result.pages, ['/orders'])
  assert.deepEqual(
    result.paths.map((p) => p.path.map((s) => s.symbol.name)),
    [['Button', 'Page']],
  )
  assert.deepEqual(
    refs(graph, file, 'Page').direct.map((r) => [r.line, r.usage, r.spelling]),
    [
      [5, 'read', undefined],
      [6, 'jsx', 'P'],
    ],
  )
  assert.deepEqual(impact(graph, file, 5).pages, ['/orders'])
  assert.deepEqual(isolated(graph)('impact', '--file', file, '--symbol', 'Button'), result)
})

await test('V02 · conditional registration keeps direct JSX and unknown URL evidence offline', () => {
  const file = 'conditional.tsx'
  const graph = scoped(fixture, file)
  const result = impact(graph, file, 'Button')
  assert.equal(result.status, 'incomplete')
  expectValue('mount.pages', result.pages, [])
  assert.deepEqual(
    result.direct.map((r) => [r.ownerName, r.line, r.usage]),
    [['Page', 3, 'jsx']],
  )
  assert.deepEqual(
    refs(graph, file, 'Page').direct.map((r) => [r.ownerName, r.line, r.usage]),
    [['App', 6, 'jsx']],
  )
  assert.deepEqual(result.diagnostics.map((d) => [d.file, d.line, d.code]).sort(), [
    [file, 2, 'unknown-page'],
    [file, 6, 'unknown-route'],
  ])
  assert.deepEqual(isolated(graph)('impact', '--file', file, '--symbol', 'Button'), result)
})

const mixed = scoped(fixture, 'mixed.tsx', 'page.tsx')
await test('V03 · an ordinary prop read still reaches the outer page through a registered alias', () => {
  const result = impact(mixed, 'page.tsx', 'Page')
  assert.equal(result.status, 'matched')
  expectValue('mount.pages', result.pages, ['/', '/archive', '/orders'])
  const outer = result.paths.find((p) => p.mount.data.path === '/')
  assert.equal(outer?.path.at(-1)?.via?.line, 10)
  assert.deepEqual(
    result.direct.map((r) => [r.line, r.usage, r.spelling]),
    [
      [5, 'read', undefined],
      [6, 'read', 'P'],
      [8, 'jsx', 'Alias'],
      [9, 'read', 'P'],
      [10, 'read', 'Alias'],
    ],
  )
  assert.deepEqual(
    page(mixed, '/').direct.map((r) => [r.local, r.component?.name, r.line]),
    [
      ['R', undefined, 8],
      ['Page', 'Page', 8],
      ['R', undefined, 9],
      ['Panel', 'Panel', 10],
    ],
  )
})

await test('V04 · edits to individual mount sites remain independent from ordinary reads', () => {
  for (const [line, paths] of [
    [8, ['/orders']],
    [9, ['/archive']],
    [10, ['/']],
  ] as const)
    expectValue('mount.pages', impact(mixed, 'mixed.tsx', line).pages, paths)
  expectValue('mount.pages', impact(mixed, 'mixed.tsx', 2).pages, ['/', '/archive', '/orders'])
})

await test('V07 · a shared alias initializer keeps ordinary uses without selecting independent mounts', () => {
  for (const [line, paths] of [
    [5, ['/', '/archive', '/orders']],
    [6, ['/', '/orders']],
  ] as const) {
    const hit = impact(mixed, 'mixed.tsx', line)
    expectValue('mount.pages', hit.pages, paths)
    assert.deepEqual(hit.paths.map((p) => p.mount.data.path).sort(), paths)
    assert.deepEqual(isolated(mixed)('impact', '--file', 'mixed.tsx', '--line', String(line)), hit)
  }
  const root = sample('routes-scope')
  replace(root, 'mixed.tsx', '<Panel value={Alias}/>', '<Panel value={P}/>')
  const graph = scoped(root, 'mixed.tsx', 'page.tsx')
  assert.deepEqual(impact(graph, 'mixed.tsx', 5).pages, ['/', '/archive', '/orders'])
  assert.deepEqual(impact(graph, 'mixed.tsx', 6).pages, ['/orders'])
})

for (const [id, attr] of [
  ['V05', 'element={ok ? <P/> : <Other/>}'],
  ['V06', 'component={ok ? P : Other}'],
] as const) {
  await test(id + ' · static path with conditional ' + attr, () => {
    const root = sample('routes-scope')
    const file = 'alias.tsx'
    replace(
      root,
      file,
      'const Button = () => null',
      'const Button = () => null, Other = () => null',
    )
    replace(root, file, 'element={<P/>}', attr)
    const graph = scoped(root, file)
    for (const name of ['Page', 'Other']) {
      const hit = impact(graph, file, name)
      expectValue('mount.pages', hit.pages, [])
      assert.equal(hit.status, 'incomplete')
      assert.deepEqual(
        hit.graphDiagnostics.map((d) => [d.line, d.code]),
        [[6, 'unknown-route']],
      )
      assert.equal(hit.direct.at(-1)?.line, 6)
    }
  })
}

const one = 'packages/one/index.tsx'
const two = 'packages/two/index.tsx'
const scenarios = [
  { kind: 'explicit', target: 'lib.js', sibling: 'lib.ts' },
  { kind: 'extensionless', target: 'lib.ts', sibling: 'lib.js' },
  { kind: 'index', target: 'folder/index.ts', sibling: 'folder/index.js' },
  { kind: 'unique', target: one, sibling: two },
  { kind: 'duplicate', target: two, sibling: one },
  { kind: 'missing', target: one, sibling: two },
] as const
type Scenario = (typeof scenarios)[number]
type Policy = 'full' | 'limited' | 'exclude' | 'deny'

function fixtureFor({ kind, target, sibling }: Scenario) {
  const root = temporary()
  function copy(file: string, source = file) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), readFileSync(join(fixture, source)))
  }
  copy('package.json')
  if (target.startsWith('packages/')) {
    copy('workspace.tsx')
    for (const file of [one, two]) {
      copy(file)
      copy(dirname(file) + '/package.json')
    }
    if (kind !== 'duplicate')
      replace(root, 'packages/two/package.json', '@sample/ui', '@sample/other')
    if (kind === 'missing')
      writeFileSync(join(root, 'packages/one/package.json'), '{"name":"@sample/ui"}')
    return { root, app: 'workspace.tsx' }
  }
  copy('explicit.tsx')
  copy(target, 'lib.js')
  copy(sibling, 'lib.ts')
  if (kind === 'extensionless') replace(root, 'explicit.tsx', './lib.js', './lib')
  if (kind === 'index') replace(root, 'explicit.tsx', './lib.js', './folder')
  return { root, app: 'explicit.tsx' }
}

function restricted(root: string, policy: 'exclude' | 'deny', blocked: string, scope = ['.']) {
  const reads: string[] = []
  const requests: string[] = []
  const revision: Revision = { observe: (file) => reads.push(file), finish: () => null }
  const plugin: BuildPlugin = {
    id: 'policy',
    setup(on) {
      if (policy === 'exclude') on.plan((plan) => plan.exclude(blocked))
      on.access(({ file }) => {
        requests.push(file)
        return policy !== 'deny' || file !== blocked
      })
    },
  }
  const { snapshot } = sdk.build(root, scope, revision, [plugin, sdk.reactRoutes()])
  assert(!reads.includes(blocked))
  assert.equal(requests.filter((f) => f === blocked).length, policy === 'deny' ? 1 : 0)
  assert(snapshot.meta.excluded.includes(blocked))
  const file = join(temporary(), 'graph.json')
  writeFileSync(file, JSON.stringify(snapshot))
  return { file, reads }
}

function request(graph: ReadSnapshot, app: string) {
  const row = graph.requests.find((r) => r.file === app && r.line === 2)
  assert(row)
  return [row.status, row.target, row.reason]
}

function resolution(scenario: Scenario, policy: Policy) {
  if (scenario.kind === 'duplicate') return ['unresolved', null, 'ambiguous-workspace-member']
  if (scenario.kind === 'missing') return ['unresolved', null, 'no-static-root-entry']
  if (policy !== 'full') return ['excluded', null, 'outside-scope']
  return ['resolved', scenario.target, undefined]
}

let sequence = 0
for (const scenario of scenarios) {
  for (const policy of ['full', 'limited', 'exclude', 'deny'] as const) {
    const id = 'F' + String(++sequence).padStart(2, '0')
    await test(id + ' · R03/R18 ' + scenario.kind + ' under ' + policy + ' scope', () => {
      const { root, app } = fixtureFor(scenario)
      const { target, sibling } = scenario
      const scope = policy === 'limited' ? [app, sibling] : ['.']
      const graph =
        policy === 'full' || policy === 'limited'
          ? scoped(root, ...scope)
          : restricted(root, policy, target).file
      const { snapshot } = parse(readFileSync(graph, 'utf8'))
      const expected = resolution(scenario, policy)
      expectValue('resolve.request', request(snapshot, app), expected)
      const resolved = expected[0] === 'resolved'
      const sources = policy === 'full' ? [target, sibling] : [sibling]
      assert.deepEqual(snapshot.files.map((f) => f.file).sort(), [app, ...sources].sort())
      assert.deepEqual(
        snapshot.diagnostics.map((d) => [d.file, d.line, d.code]),
        resolved ? [] : [[app, 2, expected[0] + '-request']],
      )
      for (const source of sources) {
        const hit = impact(graph, source, 'Button')
        const used = resolved && source === target
        assert.deepEqual(hit.pages, used ? ['/dashboard'] : [])
        expectValue(
          'resolve.uses',
          hit.direct.map((r) => [r.file, r.line, r.usage]),
          used ? [[app, 3, 'jsx']] : [],
        )
        if (!resolved) assert.equal(hit.status, 'incomplete')
        if (resolved) assert.equal(hit.status, used ? 'matched' : 'zero')
      }
    })
  }
}

for (const [id, policy, path] of [
  ['F25', 'deny', 'packages/two/package.json'],
  ['F26', 'exclude', 'packages/two'],
] as const) {
  await test(id + ' · denied workspace metadata prevents proving a unique provider', () => {
    const root = sample('routes-scope')
    writeFileSync(join(root, 'packages/two/package.json'), 'invalid JSON must never be read')
    const { file, reads } = restricted(root, policy, path, ['workspace.tsx', 'packages/one'])
    const graph = parse(readFileSync(file, 'utf8')).snapshot
    expectValue('resolve.request', request(graph, 'workspace.tsx'), [
      'unresolved',
      null,
      'incomplete-workspace',
    ])
    expectValue(
      'resolve.reads',
      reads.sort(),
      ['package.json', 'packages/one/package.json', one, 'workspace.tsx'].sort(),
    )
    assert.deepEqual(impact(file, one, 'Button').pages, [])
  })
}

await test('F27 · pnpm discovery reads only member manifests and selected sources', () => {
  const root = sample('routes-scope')
  writeFileSync(
    join(root, 'pnpm-workspace.yaml'),
    'packages:\n  - packages/*\n  - "!packages/unrelated"\n',
  )
  mkdirSync(join(root, 'packages/unrelated'))
  writeFileSync(join(root, 'packages/unrelated/package.json'), 'unrelated invalid manifest')
  const reads: string[] = []
  const { snapshot } = sdk.build(root, ['workspace.tsx', 'packages/one'], {
    observe: (file) => reads.push(file),
    finish: () => null,
  })
  expectValue('resolve.request', request(snapshot, 'workspace.tsx'), [
    'unresolved',
    null,
    'ambiguous-workspace-member',
  ])
  expectValue(
    'resolve.reads',
    reads.sort(),
    [
      'package.json',
      'pnpm-workspace.yaml',
      'packages/one/package.json',
      'packages/two/package.json',
      one,
      'workspace.tsx',
    ].sort(),
  )
})
