import { test, expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import { fixture as business } from './project.mjs'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import {
  router,
  tail,
  slot,
  line,
  decl,
  sorted,
  main,
  star,
  other,
  both,
  explicit,
  same,
  single,
  pair,
  pageRoutes,
  b,
  e,
  base,
} from '../../samples/esm-edits/inputs.mjs'
const starGraph = (source, files = {}) => business({ ...base, 'bar.js': source, ...files }).graph()
function pages(g, sel, expected, key = 'link.publicPages') {
  const hit = g.hit(sel)
  expectValue(key, sorted(hit.pages), sorted(expected))
  assert.deepEqual(
    hit.origins.map((o) => [o.input, o.pages]),
    [[sel, sorted(expected)]],
  )
}
function broken(hit, file, code) {
  assert.equal(hit.status, 'incomplete')
  expectValue(
    'link.brokenBranch',
    hit.diagnostics.filter((d) => d.file === file && d.code === code).map((d) => d.line),
    [1],
  )
}
test('P01 star edit selects both publicly exposed names, excluding bypass and default', () => {
  const g = starGraph(star, {
    'screen.tsx': pair,
    'bypass.tsx':
      router +
      "import Main,{Button} from './main.js'\nconst Page=()=> <Button/>\nconst Other=()=> <Main/>\n" +
      pageRoutes.replace("'/p'", "'/bypass'"),
  })
  pages(g, b, ['/bypass', '/p'])
  pages(g, e, ['/p'])
  pages(g, line('bar.js', 1), ['/audit', '/p'])
  assert.deepEqual(g.direct(e), [['screen.tsx', 3, 'A', 'jsx']])
  assert.deepEqual(g.direct(slot('bar.js', 'Badge')), [['screen.tsx', 4, 'Audit', 'jsx']])
})
test('P02 changed star cannot include explicit overrides', () => {
  const g = starGraph(star + "\nexport {Button} from './other.js'", {
    'other.js': other,
    'screen.tsx': pair,
  })
  pages(g, line('bar.js', 1), ['/audit'])
  pages(g, line('bar.js', 2), ['/p'])
  pages(g, b, [])
})
test('P03 two disjoint star arms select consumers by line', () => {
  const g = starGraph(both, {
    'a.js': "export {Button} from './main.js'",
    'b.js': "export {Badge} from './main.js'",
    'screen.tsx': pair,
  })
  pages(g, line('bar.js', 1), ['/p'])
  pages(g, line('bar.js', 2), ['/audit'])
})
test('P04 star with no consumers is known but unused', () => {
  const g = business({ 'bar.js': star, 'main.js': main }).graph()
  expectValue('link.unusedSlot', g.uses(e).status, 'zero')
  assert.equal(g.hit(e).status, 'zero')
})
test('P05 missing sibling through a nested star cannot establish a unique origin', () => {
  const g = starGraph(both, { 'a.js': star, 'b.js': "export * from './missing.js'" })
  broken(g.hit(b), 'b.js', 'unresolved-request')
  expectValue('link.brokenBranch', g.direct(b), [])
  pages(g, b, [], 'link.brokenBranch')
})
test('P06 syntax-broken descendant cannot tunnel through a second star', () => {
  const g = starGraph(both, {
    'a.js': star,
    'b.js': "export * from './bad.js'",
    'bad.js': 'export const =',
  })
  broken(g.hit(b), 'bad.js', 'parse-error')
  expectValue('link.brokenBranch', g.direct(b), [])
})
test('P07 explicit export shields the intended name from a broken sibling two levels down', () => {
  const g = starGraph("export * from './a.js'", {
    'a.js': explicit + "\nexport * from './b.js'",
    'b.js': "export * from './bad.js'",
    'bad.js': 'export const =',
  })
  pages(g, b, ['/p'])
  broken(g.hit(b), 'bad.js', 'parse-error')
})
test('P08 source and public export have distinct consumers even through a cycle', () => {
  const g = starGraph(star + "\nexport * from './loop.js'", {
    'loop.js': "export * from './bar.js'",
    'other.tsx':
      router + "import {Button as Render} from './main.js'" + tail.replace("'/p'", "'/bypass'"),
  })
  pages(g, b, ['/p', '/bypass'])
  pages(g, e, ['/p'])
  assert.deepEqual(g.direct(e), [['screen.tsx', 3, 'Page', 'jsx']])
})
test('P09 same binding, two public aliases through star remain independently queryable', () => {
  const g = starGraph("export * from './aliases.js'", {
    'aliases.js': "export {Button,Button as Badge} from './main.js'",
    'screen.tsx': pair,
  })
  pages(g, b, ['/audit', '/p'])
  pages(g, e, ['/p'])
  pages(g, slot('bar.js', 'Badge'), ['/audit'])
})
test('P10 star diamond records each branch but only one actual use and one path', () => {
  const g = starGraph(both, same)
  assert.deepEqual(g.direct(b), [['screen.tsx', 3, 'Page', 'jsx']])
  expectValue(
    'link.twoArms',
    sorted(
      g
        .uses(b)
        .forwards.filter((f) => f.file === 'bar.js')
        .map((f) => f.line),
    ),
    [1, 2],
  )
  assert.equal(g.hit(b).paths.length, 1)
})
test('P11 an uncertain star cannot erase a different name protected by an explicit export', () => {
  const g = starGraph(both + "\nexport {Badge} from './main.js'", {
    'a.js': star,
    'b.js': "export * from './missing.js'",
    'screen.tsx': pair,
  })
  pages(g, b, [])
  pages(g, decl('main.js', 'Badge'), ['/audit'])
  broken(g.hit(b), 'b.js', 'unresolved-request')
})

test('P12 default and named imports in one statement remain independent', () => {
  const screen = pair.replace('{Button as B,Badge as C}', 'B, {Badge as C}')
  const g = starGraph(star + "\nexport {default} from './main.js'", { 'screen.tsx': screen })
  pages(g, decl('main.js', 'Main'), ['/p'])
  pages(g, decl('main.js', 'Badge'), ['/audit'])
  pages(g, b, [])
})
test('P13 bare and empty imports produce no consumers of sibling values', () => {
  const g = business({
    'main.js': main,
    'init.js': "import './main.js'; import {} from './main.js'",
  }).graph()
  expectValue('space.noRuntime', g.uses(b).status, 'zero')
  assert.deepEqual(g.direct(b), [])
})
test('P14 moving an explicit alias onto the declaration line must not hide the export evidence', () => {
  for (const separator of ['\n', ' ']) {
    const g = starGraph(star, {
      'main.js': 'const Button=()=>null;' + separator + 'export {Button as Save}',
      'screen.tsx': router + single.replace('Button', 'Save') + tail,
    })
    pages(g, b, ['/p'])
    assert(
      g.uses(b).forwards.some((f) => f.file === 'main.js' && f.name === 'Save'),
      'missing local alias evidence',
    )
  }
})
test('P15 live default follows later reassignment', async () => {
  const app = business({
    'main.js': 'let Button=()=>1\nexport { Button as default }\nexport {Button}\nButton=()=>2',
    'bar.js': "export {Button, default as Badge} from './main.js'",
    'screen.tsx': pair,
  })
  const mod = await import(pathToFileURL(join(app.root, 'main.js')).href)
  assert.equal(mod.default, mod.Button)
  pages(app.graph(), line('main.js', 4), ['/p', '/audit'], 'write.capture')
})
test('P16 a captured default is not changed by a later reassignment', async () => {
  const app = business({
    'main.js': 'let Button=()=>1\nexport default Button\nexport {Button}\nButton=()=>2',
    'bar.js': "export {Button, default as Badge} from './main.js'",
    'screen.tsx': pair,
  })
  const mod = await import(pathToFileURL(join(app.root, 'main.js')).href)
  assert.notEqual(mod.default, mod.Button)
  pages(app.graph(), line('main.js', 4), ['/p'], 'write.capture')
})
