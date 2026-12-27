import assert from 'node:assert/strict'
import { test, expectValue } from '../../../tests/contracts/scenario.mjs'
import type { LinkInput } from '@depfox/core'
import { javascript } from './index.ts'

function extract(source: string) {
  return javascript.analyzeFile('example.ts', source, () => {})
}

await test('Erased default exports have no value capture or runtime read', () => {
  for (const declaration of [
    "import type {Shape} from './types'",
    "import {type Shape} from './types'",
    'interface Shape {}',
    'type Shape = number',
  ]) {
    const s = extract('export default Shape\n' + declaration)
    assert.deepEqual(s.diagnostics, [])
    expectValue('space.noRuntime', s.references, [])
    assert.deepEqual(
      s.exports.map((e) => [e.name, e.local, e.space, e.form]),
      [['default', 'Shape', 'type', 'alias']],
    )
  }
})

await test('TS wrappers preserve capture identity while a named default remains live', () => {
  for (const expression of [
    'Button',
    'Button!',
    '(Button as unknown)!',
    'Button satisfies unknown',
  ]) {
    const s = extract(`let Button = () => 1
export {Button as Live}
export default ${expression}
Button = () => 2`)
    const input: LinkInput = { ...s, links: [] }
    const file = s.file
    const source = s.symbols[0]!.id
    const mod = {
      file,
      failed: false,
      locals: new Map([['Button', source]]),
      bindings: new Map(),
      references: new Map(),
    }
    javascript.link(input, new Map([[file, mod]]))
    assert.deepEqual(s.diagnostics, [])
    expectValue(
      'write.capture',
      input.links.map((link) => [link.name, link.source, link.capture]),
      [
        ['Live', source, undefined],
        ['default', source, 1],
      ],
    )
    assert.deepEqual(s.anchors, [{ file, symbol: source, line: 4, end: 4 }])
  }
})

await test('Computed keys retain type evidence for erased members and actual reads for values', () => {
  const s = extract(`const key = 'name'
interface Shape { [key]: string }; interface Methods { [key](): void }
declare class Header { [key](): void }
abstract class HeaderBase { abstract [key]: string }; class Render { [key]() {} }
const value = { [key]: 1 } satisfies { [key]: number }`)
  assert.deepEqual(s.diagnostics, [])
  expectValue(
    'space.runtime',
    s.references.map((r) => [r.local, r.line, r.usage]),
    [
      ['key', 2, 'type'],
      ['key', 2, 'type'],
      ['key', 3, 'type'],
      ['key', 4, 'type'],
      ['key', 4, 'read'],
      ['key', 5, 'read'],
      ['key', 5, 'type'],
    ],
  )
})

await test('A multiline condition and assignment retain separate ranges and lexical ownership', () => {
  const s = extract(`export let Button
const flag = false
const initial = 1
if (flag) {
  Button = () =>
    initial
  { let Button; Button = 1 }
}
if (false) Button = 2
function deferred() { Button = 3 }`)
  expectValue(
    'write.range',
    s.anchors.map((a) => [s.symbols[a.symbol]?.name, a.line, a.end]).sort(),
    [
      ['Button', 4, 4],
      ['Button', 5, 6],
    ],
  )
  assert.deepEqual(
    s.references.map((r) => [r.local, r.line, s.symbols[r.owner]?.name]),
    [
      ['flag', 4, 'Button'],
      ['initial', 6, 'Button'],
    ],
  )
  assert.deepEqual(
    s.diagnostics.map((d) => [d.code, d.line]),
    [['unknown-write', 5]],
  )
})

await test('Literal star and empty exports retain entry ranges separate from their requests', () => {
  const s = extract(`import {
  '*' as Star,
  '' as Empty
} from './lib'
import * as Namespace from './lib'
export {Star as '*', Empty as ''}
export {
  '' as Save
} from './lib'`)
  assert.deepEqual(s.diagnostics, [])
  assert.deepEqual(
    s.requests.map((r) => [r.line, r.end, r.specifierRange?.line, r.specifierRange?.end]),
    [
      [1, 4, 4, 4],
      [5, 5, 5, 5],
      [7, 9, 9, 9],
    ],
  )
  expectValue(
    'binding.entries',
    s.imports.map((b) => [b.local, b.imported, !!b.namespace, b.line]),
    [
      ['Star', '*', false, 2],
      ['Empty', '', false, 3],
      ['Namespace', '*', true, 5],
    ],
  )
  expectValue(
    'binding.entries',
    s.exports.map((e) => [e.name, e.local ?? e.imported, !!e.star, e.line]),
    [
      ['*', 'Star', false, 6],
      ['', 'Empty', false, 6],
      ['Save', '', false, 8],
    ],
  )
})

await test('Nested CommonJS assignments report their own sites and respect shadowed globals', () => {
  const s = extract(`const assigned = (module['exports'] = 1)
function publish() { exports.x = assigned }
function update() { module.exports.count++ }
function local(module, exports, require) {
  module.exports = require('./local')
  exports.x = assigned
}
const lazy = () => import('./lib')`)
  assert.deepEqual(s.requests, [])
  assert.deepEqual(s.exports, [])
  expectValue(
    'unknown.locations',
    s.diagnostics.map((d) => [d.code, d.message, d.line]),
    [
      ['unsupported', 'CommonJS export', 1],
      ['unsupported', 'CommonJS export', 2],
      ['unsupported', 'CommonJS export', 3],
      ['unsupported', 'Dynamic import', 8],
    ],
  )
})
