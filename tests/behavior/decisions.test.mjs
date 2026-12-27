import assert from 'node:assert/strict'
import { test, expectValue, expectFailure } from '../contracts/scenario.mjs'
import {
  fixture,
  build,
  buildWith,
  javascript,
  reactRoutes,
  open,
  impact,
  findReferences,
  components,
  manifest,
} from './project.mjs'
const route = "import {Route} from 'react-router-dom'\n"
function expectPages(key, result, expected) {
  expectValue(key, [...result.pages].sort(), [...expected].sort())
  assert.deepEqual(
    [...new Set(result.paths.map((p) => p.mount.data.path))].sort(),
    [...expected].sort(),
  )
}

const pages =
  route +
  "import {Button} from './lib'\nconst Panel=()=> <Button/>\nexport const Router=()=> <Route path='/dashboard' element={<Panel/>}/>\n"

test('Q01 A1: editing a guaranteed write to Button cannot be a clean miss', () => {
  const src = 'export let Button=()=>null\nif (true) {\n  Button=()=> <button>before</button>\n}\n'
  const app = fixture({ 'lib.tsx': src, 'view.tsx': pages })
  const base = app.initial()
  app.write('lib.tsx', src.replace('before', 'after'))
  app.commit()
  const g = app.snapshot()
  expectPages('write.propagation', g.select('lib.tsx', 'symbol', 'Button'), ['/dashboard'])
  const changed = [g.select('lib.tsx', 'line', 3), g.diff(base)]
  for (const hit of changed) {
    expectPages('write.propagation', hit, ['/dashboard'])
    assert.deepEqual(hit.diagnostics, [])
    assert.equal(hit.status, 'matched')
  }
})

test('Q02 R10: deleting a line in a private function must not select its namesake export', () => {
  const src =
    'function Button(){\n  const unused=0\n  return <button/>\n}\nexport const Home=()=> <Button/>\nconst Secondary=()=> <aside/>\nexport { Secondary as Button }\n'
  const router =
    route +
    "import {Home,Button} from './home'\nexport const Routes=()=> <><Route path='/home' element={<Home/>}/><Route path='/secondary' element={<Button/>}/></>"
  const app = fixture({ 'home.tsx': src, 'router.tsx': router })
  const base = app.initial()
  app.write('home.tsx', src.replace('  const unused=0\n', ''))
  app.commit()
  const g = app.snapshot()
  expectPages('git.deletion', g.select('home.tsx', 'declaration', 'Button'), ['/home'])
  expectPages('git.deletion', g.select('home.tsx', 'export', 'Button'), ['/secondary'])
  expectPages('git.deletion', g.diff(base), ['/home'])
})

test('Q03 A1: changing one imported binding affects its local render and its forwarded consumers', () => {
  const g = fixture({
    'lib.tsx': 'export const Button=()=> <span/>',
    'index.tsx':
      "import {Button} from './lib'\nexport {Button as Save}\nexport const Local=()=> <Button/>",
    'app.tsx':
      route +
      "import {Local,Save} from './index'\nconst Pub=()=> <Save/>\nexport const App=()=> <><Route path='/local' element={<Local/>}/><Route path='/pub' element={<Pub/>}/></>",
  }).snapshot()
  expectPages('range.changed', g.select('index.tsx', 'line', 2), ['/pub'])
  expectPages('range.changed', g.select('index.tsx', 'line', 1), ['/pub', '/local'])
})

test('Q04 A1: changing adjacent header and registration lines must cover both edits', () => {
  const g = fixture({
    'app.tsx':
      route +
      "const Page=()=>null\nfunction App(){return <>\n  <header>Report</header>\n  <Route path='/orders' element={<Page/>}/>\n</>}\nexport const Root=()=> <Route path='/' element={<App/>}/>",
  }).snapshot()
  expectPages('mount.pages', g.select('app.tsx', 'line', 4), ['/'])
  expectPages('mount.pages', g.select('app.tsx', 'line', 5), ['/orders'])
  expectPages('mount.pages', g.select('app.tsx', 'line', '4-5'), ['/', '/orders'])
})

function screen(alias, element, path) {
  const code =
    route +
    'const Button=()=>null\nconst Page=()=> <Button/>\nfunction App(){\n' +
    alias +
    '\nreturn <Route path=' +
    path +
    ' element={' +
    element +
    "}/>}\nexport const Root=()=> <Route path='/' element={<App/>}/>"
  return fixture({ 'app.tsx': code }).snapshot()
}
test('Q05 A4: a local const alias at a mount must not create an extra outer page', () => {
  const direct = screen('', '<Page/>', "'/orders'")
  expectPages('mount.pages', direct.select('app.tsx', 'symbol', 'Button'), ['/orders'])
  const alias = screen('const P=Page', '<P/>', "'/orders'")
  expectPages('mount.pages', alias.select('app.tsx', 'symbol', 'Button'), ['/orders'])
})
test('Q06 A4: an unknown route with a conditional child retains the use without promoting the parent', () => {
  const g = screen('const url=location.pathname, ok=location.hash', 'ok ? <Page/> : null', '{url}')
  const hit = g.select('app.tsx', 'symbol', 'Button')
  assert(hit.direct.some((d) => d.ownerName === 'Page' && d.line === 3))
  assert(hit.diagnostics.some((d) => d.code === 'unknown-route'))
  expectPages('mount.pages', hit, [])
})
test('Q07 B2: a computed key of an erased interface must not trigger a runtime regression', () => {
  const g = fixture({
    'defs.ts': "export const field='status' as const",
    'app.tsx':
      route +
      "import {field} from './defs'\nfunction Page(){interface Props{[field]: string}; return null}\nexport const App=()=> <Route path='/a' element={<Page/>}/>",
  }).snapshot()
  expectPages('space.noRuntime', g.select('defs.ts', 'symbol', 'field'), [])
})

test('Q08 R18: limiting scope must not redirect an explicit existing JS file to its TS sibling', () => {
  const app = fixture({
    'lib.js': 'export const Button=()=>null',
    'lib.ts': 'export const Button=()=>null',
    'view.tsx': pages.replace("'./lib'", "'./lib.js'"),
  })
  const full = app.snapshot()
  expectPages('resolve.package', full.select('lib.js', 'symbol', 'Button'), ['/dashboard'])
  expectPages('resolve.package', full.select('lib.ts', 'symbol', 'Button'), [])
  const partial = app.snapshot('lib.ts', 'view.tsx')
  const hit = partial.select('lib.ts', 'symbol', 'Button')
  expectPages('resolve.package', hit, [])
  expectValue(
    'resolve.package',
    hit.diagnostics.filter((d) => d.file === 'view.tsx').map((d) => [d.line, d.code]),
    [[2, 'excluded-request']],
  )
})

test('Q09 A7: narrowing scope alone cannot prove one of two same-name packages is the provider', () => {
  const pkg = JSON.stringify({ name: '@sample/ui', exports: { '.': './index.tsx' } })
  const app = fixture({
    'package.json': JSON.stringify({ ...JSON.parse(manifest), workspaces: ['apps/*', 'libs/*'] }),
    'apps/app/view.tsx': pages.replace("'./lib'", "'@sample/ui'"),
    'libs/one/package.json': pkg,
    'libs/one/index.tsx': 'export const Button=()=>null',
    'libs/two/package.json': pkg,
    'libs/two/index.tsx': 'export const Button=()=>null',
  })
  for (const g of [app.snapshot(), app.snapshot('apps/app', 'libs/one')]) {
    const hit = g.select('libs/one/index.tsx', 'symbol', 'Button')
    expectPages('resolve.package', hit, [])
    assert.equal(hit.status, 'incomplete')
  }
})

test('Q10 B5: the documented Location can be a read symbol returned from the same API', () => {
  const app = fixture({ 'page.ts': 'export const Price=1\nexport const Order=2\n' })
  const plugin = {
    id: 'pricing',
    setup(on) {
      on.link((api) => {
        const [price, order] = api.declarations('page.ts')
        api.addEdge(price.id, order.id, order)
      })
    },
  }
  const graph = open(build(app.root, ['.'], null, [plugin]).snapshot)
  const hit = impact(graph, [{ file: 'page.ts', name: 'Price' }])
  expectValue('fact.edge', hit.symbols.map((s) => s.name).sort(), ['Order', 'Price'])
})
test('Q11 B3: an invalid numeric symbol ID should not be indistinguishable from an unused declaration', () => {
  const g = fixture({ 'source.ts': 'export const Unused=1' }).snapshot().read()
  const id = g.declarations('source.ts')[0].id
  assert.deepEqual(findReferences(g, id), [])
  assert.throws(() => g.symbol(999))
  expectFailure('range.invalid', () => findReferences(g, 999), /Invalid symbol ID/)
})

test('Q12 A5 boundary: a contradictory local reference from an adapter must not silently change the rendered component', () => {
  const app = fixture({
    'app.tsx':
      route +
      "const Button=()=>null\nconst Badge=()=>null\nconst Page=()=> <Button/>\nexport const App=()=> <Route path='/order' element={<Page/>}/>",
  })
  const control = components(open(build(app.root).snapshot), '/order')
  assert.equal(control.direct[0].component.name, 'Button')
  let changed = false
  const adapter = {
    ...javascript,
    analyzeFile(...args) {
      const summary = javascript.analyzeFile(...args)
      const use = summary.references.find((r) => r.local === 'Button' && r.usage === 'jsx')
      use.source = summary.symbols.find((s) => s.name === 'Badge').id
      changed = true
      return summary
    },
  }
  expectFailure(
    'adapter.invalid',
    () => open(buildWith(adapter, app.root, ['.'], null, [reactRoutes()]).snapshot),
    /reference|source|binding|symbol|local/i,
  )
  assert(changed)
})

test('Q13 Control: different branches change different components, only the feature belongs in the diff', () => {
  const app = fixture({
    'Button.tsx': 'export const Button=()=> <button>blue</button>\n',
    'Badge.tsx': 'export const Badge=()=> <span>small</span>\n',
    'pages.tsx':
      route +
      "import {Button} from './Button'\nimport {Badge} from './Badge'\nexport const Home=()=> <Button/>\nexport const Other=()=> <Badge/>\nexport const Router=()=> <><Route path='/order' element={<Home/>}/><Route path='/audit' element={<Other/>}/></>",
  })
  const common = app.initial()
  app.git('branch', 'feature')
  app.write('Badge.tsx', 'export const Badge=()=> <span>large</span>\n')
  const target = app.commit()
  app.git('switch', '-q', 'feature')
  app.write('Button.tsx', 'export const Button=()=> <button>green</button>\n')
  app.commit()
  const hit = app.snapshot().diff(target)
  expectPages('git.mergeBase', hit, ['/order'])
  expectValue('git.mergeBase', hit.changes.mergeBase, common)
})

test('Q14 Control: each input keeps only its own pages, including no-use and outside cases', () => {
  const g = fixture({
    'app.tsx':
      route +
      "const A=()=>null\nconst B=()=>null\nconst Unused=()=>null\nconst Home=()=> <A/>\nconst Catalog=()=> <B/>\nexport const Root=()=> <><Route path='/a' element={<Home/>}/><Route path='/b' element={<Catalog/>}/></>",
  })
    .snapshot()
    .read()
  const inputs = ['A', 'B', 'Unused'].map((name) => ({ file: 'app.tsx', name }))
  inputs.push({ file: 'outside.ts', name: 'Out' })
  for (const order of [inputs, [...inputs].reverse()]) {
    const hit = impact(g, order)
    expectPages('impact.pages', hit, ['/a', '/b'])
    assert.equal(hit.status, 'incomplete')
    expectValue(
      'impact.inputs',
      hit.origins.map((o) => o.input),
      order,
    )
    const expected = {
      A: ['matched', ['/a']],
      B: ['matched', ['/b']],
      Unused: ['zero', []],
      Out: ['out-of-scope', []],
    }
    expectValue(
      'impact.inputs',
      hit.origins.map((o) => o.pages),
      order.map((o) => expected[o.name][1]),
    )
    expectValue(
      'scope.states',
      hit.origins.map((o) => o.status),
      order.map((o) => expected[o.name][0]),
    )
    const paths = hit.paths.map((p) => [
      p.path[0].symbol.name,
      p.path.at(-1).symbol.name,
      p.mount.data.path,
    ])
    assert.deepEqual(paths.sort(), [
      ['A', 'Home', '/a'],
      ['B', 'Catalog', '/b'],
    ])
  }
})
