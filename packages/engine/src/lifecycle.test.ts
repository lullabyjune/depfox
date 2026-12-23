import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { javascript } from '@depfox/language-javascript'
import { build, reactRoutes, type BuildPlugin } from './index.ts'

const orders = 'samples/react-orders'
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'depfox-hooks-'))
  writeFileSync(
    join(root, 'client.ts'),
    "import {A} from 'ui'; import {B} from 'ui'; export const C=A+B",
  )
  writeFileSync(join(root, 'lib.ts'), 'export const A=1,B=2')
  writeFileSync(join(root, 'blocked.ts'), 'const =')
  return root
}
await test('Zero, one and twenty subscribers share one extraction per file', () => {
  for (const count of [0, 1, 20]) {
    let calls = 0
    let events = 0
    const plugins: BuildPlugin[] = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      setup(on) {
        on.analyze(() => {
          events++
        })
      },
    }))
    const { snapshot } = build(orders, ['.'], null, plugins, {
      ...javascript,
      analyzeFile(file, code, emit) {
        calls++
        return javascript.analyzeFile(file, code, emit)
      },
    })
    assert.equal(calls, snapshot.files.length)
    assert.equal(events > 0, count > 0)
  }
})
await test('Task state is isolated even when a plugin is reused and a failed setup is disposed', () => {
  const route = reactRoutes()
  const repeat = () => build(orders, ['.'], null, [route]).snapshot
  assert.equal(repeat().facts.filter((row) => row.kind === 'web.mount').length, 2)
  assert.deepEqual(repeat(), repeat())
  assert.throws(() => build(orders, ['.'], null, [route, route]), /Duplicate plugin.*\[0\].*\[1\]/)
  const log: string[] = []
  const first: BuildPlugin = {
    id: 'first',
    setup(on) {
      on.dispose(() => {
        log.push('first')
      })
    },
  }
  const last: BuildPlugin = {
    id: 'last',
    setup(on) {
      on.dispose(() => {
        log.push('last')
        throw new Error('release')
      })
      throw new Error('boom')
    },
  }
  assert.throws(
    () => build(orders, ['.'], null, [first, last]),
    /last at setup: boom[\s\S]*last at dispose: release/,
  )
  assert.deepEqual(log, ['last', 'first'])
})

await test('Subscriptions and controlled writes expire. Graph notification is read-only', () => {
  const log: string[] = []
  const late: (() => void)[] = []
  const plugin: BuildPlugin = {
    id: 'business',
    setup(on) {
      late.push(() => on.link(() => {}))
      on.plan((api) => {
        log.push('plan')
        late.push(() => api.exclude('src'))
      })
      on.link((api) => {
        log.push('link')
        const from = api.resolveExport('lib.ts', 'A')!
        const at = { file: 'client.ts', line: 1, end: 1 }
        const to = api.createSymbol({ ...at, name: 'virtual' })
        api.addEdge(from, to, at)
        const fact = { ...at, kind: 'business.example', symbol: to, data: { value: 1 } }
        api.addFact(fact)
        fact.data.value = 2
        late.push(() => api.addFact(fact))
      })
      on.graphReady((g) => {
        log.push('ready')
        assert(Object.isFrozen(g.snapshot.symbols))
        assert.equal(g.factsByKind('business.example')[0]?.data.value, 1)
        assert.equal(g.snapshot.references.filter((ref) => ref.usage === 'plugin').length, 1)
        for (const attempt of late) assert.throws(attempt, /closed/)
      })
      on.dispose(() => {
        log.push('dispose')
      })
    },
  }
  build(fixture(), ['.'], null, [plugin])
  assert.deepEqual(log, ['plan', 'link', 'ready', 'dispose'])
})

await test('Access gates reads, resolution runs once per importer and retains each occurrence', () => {
  const log: string[] = []
  const alias: BuildPlugin = {
    id: 'alias',
    setup(on) {
      on.access(({ file }) => file !== 'blocked.ts')
      on.resolve(({ current }) => {
        log.push(current)
        return { rewrite: '@' + current }
      })
    },
  }
  const terminal: BuildPlugin = {
    id: 'final',
    setup(on) {
      on.resolve(({ current }) => {
        log.push(current)
        return { target: './lib.ts' }
      })
    },
  }
  const unused: BuildPlugin = {
    id: 'unused',
    setup(on) {
      on.resolve(() => {
        throw new Error('late')
      })
    },
  }
  const graph = build(fixture(), ['.'], null, [alias, terminal, unused]).snapshot
  assert.deepEqual(log, ['ui', '@ui'])
  assert.equal(graph.files.length, 2)
  assert(graph.meta.excluded.includes('blocked.ts'))
  assert.deepEqual(graph.diagnostics, [])
  assert.deepEqual(
    graph.requests.map((r) => r.target),
    ['lib.ts', 'lib.ts'],
  )
  const limited = build(fixture(), ['client.ts'], null, [terminal]).snapshot
  assert(limited.requests.every((row) => row.status === 'excluded'))
})
await test('Plugin failures keep phase and file and always dispose', () => {
  let released = false
  const plugin: BuildPlugin = {
    id: 'error',
    setup(on) {
      on.dispose(() => {
        released = true
      })
      on.analyze(() => {
        throw new Error('failed')
      })
    },
  }
  assert.throws(() => build(orders, ['.'], null, [plugin]), /Plugin error at analyze .*tsx: failed/)
  assert(released)
})
await test('A selected factory can submit a static dependency during analysis. Unselected code never loads', () => {
  const root = fixture()
  writeFileSync(join(root, 'view.tsx'), 'export const View=()=> <Extension/>')
  let late: () => void = () => assert.fail('no syntax callback')
  const calls: string[] = []
  const extension: BuildPlugin = {
    id: 'selected',
    setup(on) {
      on.plan((plan) => plan.exclude('blocked.ts'))
      on.analyze((event, api) => {
        if (event.name !== 'Extension') return
        late = () => api.request('./lib', event.line)
        late()
      })
      on.resolve(({ specifier }) => {
        if (specifier === 'ui') return { block: 'forbidden' }
      })
      on.dispose(() => {
        calls.push('dispose')
      })
    },
  }
  const graph = build(root, ['.'], null, {
    enabled: ['selected'],
    available: [
      {
        id: 'unused',
        source: 'custom',
        create() {
          throw new Error('unused')
        },
      },
      {
        id: 'selected',
        source: 'custom',
        create: () => extension,
        dispose: () => calls.push('factory'),
      },
    ],
  }).snapshot
  assert.deepEqual(graph.meta.plugins, ['selected'])
  assert.equal(graph.requests.find((r) => r.file === 'view.tsx')?.target, 'lib.ts')
  assert.equal(graph.requests.filter((r) => r.reason === 'forbidden').length, 2)
  assert.throws(late, /closed/)
  assert.deepEqual(calls, ['dispose', 'factory'])
})
