import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import { resolve } from 'node:path'
import { build, normalize, type BuildPlugin as Plugin } from './index.ts'
import { javascript } from '@depfox/language-javascript'

await test('Lexical bindings exclude parameters and preserve private initializers', () => {
  const s = javascript.analyzeFile(
    'file.ts',
    'const x=1; export const a=x, f=(x:number)=>x; export function g(){return x}',
    () => {},
  )
  expectValue(
    'binding.owners',
    s.references.map((r) => s.symbols[r.owner]?.name),
    ['a', 'g'],
  )
  expectValue(
    'adapter.extraction',
    s.exports.map((e) => e.name),
    ['a', 'f', 'g'],
  )
})
await test('Normalize both Windows and POSIX inputs and reject scope escapes', () => {
  expectValue('resolve.paths', normalize('src\\ui\\..\\lib'), 'src/lib')
  expectValue('resolve.paths', normalize('./src/lib/'), 'src/lib')
  for (const path of ['../a', '/root', 'C:\\a', '..\\external'])
    assert.throws(() => normalize(path))
})
await test('Tag events follow subscription order, then a single link call per plugin', () => {
  const events: string[] = []
  function plugin(id: string): Plugin {
    return {
      id,
      setup(on) {
        on.analyze((tag) => {
          events.push(id + tag.name)
        })
        on.link(() => {
          events.push(id + '!')
        })
      },
    }
  }
  const { snapshot } = build(resolve('samples/react-orders'), ['.'], null, [
    plugin('a'),
    plugin('b'),
  ])
  const tags = [
    'B',
    'InternalButton',
    'Badge',
    'InternalButton',
    'Route',
    'OrderPage',
    'Route',
    'AuditPage',
    'button',
    'small',
  ]
  expectValue('lifecycle.delivery', events, [
    ...tags.flatMap((name) => ['a' + name, 'b' + name]),
    'a!',
    'b!',
  ])
  assert.equal(events.filter((e) => e === 'aRoute').length, 2)
  assert.deepEqual(events.slice(0, 2), ['aB', 'bB'])
  assert.equal(snapshot.facts.length, 0)
})
await test('Side effects do not invent references, unsupported syntax has locations', () => {
  const s = javascript.analyzeFile('a.js', "import './side';\nconst x = import(path)", () => {})
  expectValue('space.noRuntime', s.references, [])
  assert.equal(s.requests[0]?.kind, 'side-effect')
  assert.equal(s.diagnostics[0]?.line, 2)
})
