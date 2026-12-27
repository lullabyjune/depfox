import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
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
    const files: string[] = []
    const deliveries = Array.from({ length: count }, () => [] as string[])
    const plugins: BuildPlugin[] = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      setup(on) {
        on.analyze((tag) => {
          deliveries[i]!.push([tag.file, tag.line, tag.name].join(':'))
        })
      },
    }))
    const { snapshot } = build(orders, ['.'], null, plugins, {
      ...javascript,
      analyzeFile(file, code, emit) {
        files.push(file)
        return javascript.analyzeFile(file, code, emit)
      },
    })
    const sources = [
      'src/index.ts',
      'src/pages.tsx',
      'src/routes.tsx',
      'src/ui/Button.tsx',
      'src/ui/index.ts',
      'src/unused.ts',
    ]
    expectValue('adapter.once', files.sort(), sources)
    assert.deepEqual(snapshot.files.map((f) => f.file).sort(), sources)
    const expected = [
      'src/pages.tsx:3:B',
      'src/pages.tsx:5:InternalButton',
      'src/pages.tsx:6:Badge',
      'src/pages.tsx:7:InternalButton',
      'src/routes.tsx:4:Route',
      'src/routes.tsx:4:OrderPage',
      'src/routes.tsx:5:Route',
      'src/routes.tsx:5:AuditPage',
      'src/ui/Button.tsx:2:button',
      'src/ui/Button.tsx:4:small',
    ]
    expectValue(
      'lifecycle.delivery',
      deliveries.map((r) => r.sort()),
      Array.from({ length: count }, () => [...expected].sort()),
    )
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
  expectValue('lifecycle.release', log, ['last', 'first'])
})

function orderWithDynamicField() {
  const root = fixture()
  const code = `function useOrder() { return { amount: { total: 10 } } }
export function show(field: string) {
  const { amount } = useOrder()
  return amount[field]
}`
  writeFileSync(join(root, 'detail.ts'), code)
  return { root, offset: code.lastIndexOf('useOrder') }
}

await test('Subscriptions and controlled writes expire. Graph notification is read-only', () => {
  const { root, offset } = orderWithDynamicField()
  const expected = [{ line: 4, end: 4 }]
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
        const call = api.reference('detail.ts', offset)
        assert(call?.usage === 'call' && call.dynamicReads)
        const reads = call.dynamicReads
        assert.deepEqual(reads, expected)
        assert(Object.isFrozen(reads) && Object.isFrozen(reads[0]))
        assert.equal(Reflect.set(reads[0]!, 'line', 1), false)
        assert.equal(Reflect.set(reads, 'length', 0), false)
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
        expectValue('fact.provenance', g.factsByKind('business.example')[0]?.data.value, 1)
        assert.equal(g.snapshot.references.filter((ref) => ref.usage === 'plugin').length, 1)
        for (const attempt of late) assert.throws(attempt, /closed/)
      })
      on.dispose(() => {
        log.push('dispose')
      })
    },
  }
  const observer: BuildPlugin = {
    id: 'observer',
    setup(on) {
      on.link((api) => {
        log.push('observe')
        assert.deepEqual(api.reference('detail.ts', offset)?.dynamicReads, expected)
      })
    },
  }
  const { snapshot } = build(root, ['.'], null, [plugin, observer])
  const call = snapshot.references.find((r) => r.file === 'detail.ts' && r.usage === 'call')
  assert.deepEqual(call?.dynamicReads, expected)
  expectValue('lifecycle.phases', log, ['plan', 'link', 'observe', 'ready', 'dispose'])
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
  expectValue('lifecycle.access', log, ['ui', '@ui'])
  assert.equal(graph.files.length, 2)
  assert(graph.meta.excluded.includes('blocked.ts'))
  assert.deepEqual(graph.diagnostics, [])
  assert.deepEqual(
    graph.requests.map((r) => r.target),
    ['lib.ts', 'lib.ts'],
  )
  const limited = build(fixture(), ['client.ts'], null, [terminal]).snapshot
  expectValue(
    'lifecycle.access',
    limited.requests.map((r) => r.status),
    ['excluded', 'excluded'],
  )
  checkNestedExclusion()
})

function checkNestedExclusion() {
  // 嵌套的产物目录和确实缺失的文件都会让依赖止步，但排查方向不同。
  const root = mkdtempSync(join(tmpdir(), 'depfox-exclusion-'))
  mkdirSync(join(root, 'app/dist'), { recursive: true })
  writeFileSync(join(root, 'app/entry.ts'), "import './dist/widget'\nimport './missing'")
  writeFileSync(join(root, 'app/dist/widget.ts'), 'const =')
  const nested = build(root).snapshot
  assert(nested.meta.excluded.includes('app/dist'))
  assert.deepEqual(
    nested.files.map((f) => f.file),
    ['app/entry.ts'],
  )
  assert.deepEqual(
    nested.requests.map((r) => [r.specifier, r.status, r.reason]),
    [
      ['./dist/widget', 'excluded', 'outside-scope'],
      ['./missing', 'unresolved', 'missing-source'],
    ],
  )
  assert.deepEqual(
    nested.diagnostics.map((d) => [d.file, d.line, d.code]),
    [
      ['app/entry.ts', 1, 'excluded-request'],
      ['app/entry.ts', 2, 'unresolved-request'],
    ],
  )
}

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
  expectValue('lifecycle.release', released, true)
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
  expectValue('lifecycle.lazy', calls, ['dispose', 'factory'])
})
