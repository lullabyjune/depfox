import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { fixture as business } from './project.mjs'
import {
  router,
  tail,
  decl,
  sorted,
  main,
  single,
  pair,
  b,
  base,
} from '../../samples/esm-edits/inputs.mjs'
const starGraph = (source, files = {}) => business({ ...base, 'bar.js': source, ...files }).graph()
function pages(g, sel, expected, key = 'space.runtime') {
  const hit = g.hit(sel)
  expectValue(key, sorted(hit.pages), sorted(expected))
  assert.deepEqual(
    hit.origins.map((o) => [o.input, o.pages]),
    [[sel, sorted(expected)]],
  )
}
function unsupported(hit, file, line, code) {
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'unknown.locations',
    hit.diagnostics.filter((d) => d.file === file && d.code === code).map((d) => d.line),
    [line],
  )
}
function checkChangedSource(file, code, files, number, expected) {
  const app = business({
    ...files,
    'old.js':
      "export function Button(){return 'old button'}; export function Badge(){return 'old badge'}",
    'new.js':
      "export function Button(){return 'new button'}; export function Badge(){return 'new badge'}",
    [file]: code,
  })
  const base = app.initial()
  app.write(file, code.replace('./old.js', './new.js'))
  app.commit()
  const g = app.graph()
  const rows = [g.query('impact', '--file', file, '--line', String(number)), g.diff(base)]
  for (const [index, result] of rows.entries()) {
    const lostStarHistory = index === 1 && code.startsWith('export *')
    expectValue(
      'link.editedSource',
      sorted(result.paths.map(({ mount }) => mount.data.path)),
      sorted(expected),
    )
    expectValue('range.changed', sorted(result.pages), sorted(expected))
    assert.deepEqual(
      result.origins.map((origin) => [origin.status, origin.pages]),
      [['matched', sorted(expected)]],
    )
    assert.deepEqual(
      result.diagnostics.map((d) => [d.file, d.line, d.code]),
      lostStarHistory ? [[file, number, 'missing-history']] : [],
    )
    assert.equal(result.status, lostStarHistory ? 'incomplete' : 'matched')
  }
}
test('P17 changing only the source of a multiline import affects both bindings', () => {
  const code = pair.replace(
    "import {Button as B,Badge as C} from './bar.js'",
    "import {\n Button as B,\n Badge as C\n} from './old.js'",
  )
  checkChangedSource('screen.tsx', code, {}, 5, ['/p', '/audit'])
})
test('P18 changing only the source of a multiline named re-export affects both bindings', () => {
  checkChangedSource(
    'bar.js',
    "export {\n Button,\n Badge\n} from './old.js'",
    { 'screen.tsx': pair },
    4,
    ['/p', '/audit'],
  )
})
test('P19 a split star forwards both values after changing only its source line', () => {
  checkChangedSource('bar.js', "export *\n from './old.js'", { 'screen.tsx': pair }, 2, [
    '/p',
    '/audit',
  ])
})
test('P20 import used locally and then re-exported through star reaches both pages', () => {
  const files = { 'bar.js': "export * from './bridge.js'", 'screen.tsx': pair }
  checkChangedSource(
    'bridge.js',
    "import {Button as Local} from './old.js'\nexport {Local as Button}\nexport const Badge=()=> <Local/>",
    files,
    1,
    ['/p', '/audit'],
  )
})
test('P21 local import used solely as a forwarded export reaches its consumer', () => {
  checkChangedSource(
    'bar.js',
    "import {Button as Local} from './old.js'\nexport {Local as Button}",
    { 'screen.tsx': base['screen.tsx'] },
    1,
    ['/p'],
  )
})

test('P22 inline type re-export beside value and star export', () => {
  const g = business({
    'main.ts': 'export type Price=number\nexport const Button=()=>null',
    'bridge.ts': "export {type Price, Button} from './main'",
    'bar.ts': "export * from './bridge'",
    'screen.tsx':
      router + "import {type Price,Button as Render} from './bar'\nconst x:Price=1" + tail,
  }).graph()
  pages(g, decl('main.ts', 'Button'), ['/p'], 'space.noRuntime')
  pages(g, decl('main.ts', 'Price'), [], 'space.noRuntime')
  assert.deepEqual(g.direct(decl('main.ts', 'Price')), [])
})
test('P23 export type star cannot forward a runtime component', () => {
  const g = business({
    'main.ts': 'export const Button=()=>null',
    'bar.ts': "export type * from './main'",
    'screen.tsx': router + single.replace('./bar.js', './bar') + tail,
  }).graph()
  pages(g, decl('main.ts', 'Button'), [])
  const hit = g.hit(decl('main.ts', 'Button'))
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'space.runtime',
    hit.diagnostics.map((d) => [d.file, d.line, d.code]),
    [['screen.tsx', 2, 'unresolved-import']],
  )
})
test('P24 type star does not create a runtime conflict with a value star', () => {
  const g = business({
    'main.ts': 'export const Button=()=>null',
    'types.ts': 'export type Button=string',
    'bar.ts': "export type * from './types'\nexport * from './main'",
    'screen.tsx': router + single.replace('./bar.js', './bar') + tail,
  }).graph()
  pages(g, decl('main.ts', 'Button'), ['/p'])
  pages(g, decl('types.ts', 'Button'), [])
})
test('P25 namespace import reports the unsupported binding instead of assigning a guessed member', () => {
  const g = business({
    'main.js': main,
    'app.js': "import * as ns from './main.js'\nexport const consumer=ns.Button",
  }).graph()
  assert.deepEqual(g.direct(b), [])
  unsupported(g.hit(b), 'app.js', 1, 'unsupported-namespace')
})
test('P26 default beside namespace remains queryable and unsupported namespace has a location', () => {
  const g = business({
    'main.js': main,
    'app.tsx':
      router + "import Render, * as ns from './main.js'" + tail + '\nexport const More=ns.Button',
  }).graph()
  const hit = g.hit(decl('main.js', 'Main'))
  assert.deepEqual(hit.pages, ['/p'])
  unsupported(hit, 'app.tsx', 2, 'unsupported-namespace')
})
test('P27 namespace re-export must explain unsupported syntax', () => {
  const g = starGraph("export * as Button from './main.js'")
  unsupported(g.hit(b), 'bar.js', 1, 'unsupported')
  assert.deepEqual(g.direct(b), [])
})
test('P28 static dynamic import gives an explicit gap', () => {
  const g = business({
    'main.js': main,
    'app.js': "export const later=()=>import('./main.js')",
  }).graph()
  unsupported(g.hit(b), 'app.js', 1, 'unsupported')
  assert.deepEqual(g.direct(b), [])
})
test('P29 require call does not invent a named use, shadowed require does not raise the same issue', () => {
  const g = business({
    'main.js': main,
    'app.js': "const m=require('./main.js')\nexport function use(require){return require('item')}",
  }).graph()
  expectValue(
    'unknown.locations',
    g.hit(b).diagnostics.map((d) => [d.file, d.line]),
    [['app.js', 1]],
  )
  assert.deepEqual(g.direct(b), [])
})
test('P30 export assignment from a default wrapper reaches the page through the call', () => {
  const g = starGraph(
    "import {Button} from './main.js'\nfunction wrap(x){return x}\nexport default wrap(Button)",
    { 'screen.tsx': router + "import Render from './bar.js'" + tail },
  )
  pages(g, b, ['/p'], 'link.publicPages')
  assert.deepEqual(g.direct(b), [['bar.js', 3, 'default', 'read']])
})

test('H01 replacing a named export with a sibling retains missing old consumer evidence', () => {
  const app = business({
    'source.js': 'export const Button=1, Badge=2',
    'bar.js': "export {Button} from './source.js'",
    'screen.tsx': pair,
  })
  const base = app.initial()
  app.write('bar.js', "export {Badge} from './source.js'")
  app.commit()
  const hit = app.graph().diff(base)
  assert.deepEqual(hit.pages, ['/audit'])
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'git.deletion',
    hit.changes.diagnostics.map((d) => [d.code, d.file, d.line]),
    [['missing-history', 'bar.js', 1]],
  )
})
