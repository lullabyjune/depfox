import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expectValue } from '../contracts/scenario.mjs'
import { build, impact, invoke, temporary } from '../helpers.ts'

function project(files: Record<string, string>) {
  const root = temporary()
  for (const [file, code] of Object.entries(files)) writeFileSync(join(root, file), code)
  return build(root).file
}

function exportImpact(snapshot: string, file: string, name: string) {
  return invoke<ReturnType<typeof impact>>(
    'impact',
    '--snapshot',
    snapshot,
    '--file',
    file,
    '--export',
    name,
  )
}

const screens = `import {Save, Other} from './bar'
const Panel = () => <Save/>
const Audit = () => <Other/>
const routes = <>
  <Route path="/dashboard" element={<Panel/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>`

const writes = {
  direct: 'Button = () => 2',
  guaranteed: 'if (true) { Button = () => 2 }',
  conditional: 'if (flag) { Button = () => 2 }',
  shadowed: 'if (true) { let Button; Button = () => 2 }',
}
const defaults = { live: 'export {Button as default}', captured: 'export default Button' }
let number = 0
for (const [kind, write] of Object.entries(writes)) {
  for (const [form, syntax] of Object.entries(defaults)) {
    for (const order of ['before', 'after']) {
      const id = 'L' + String(++number).padStart(2, '0')
      await test(`${id} · ${kind} write ${order} ${form} default`, () => {
        const before = order === 'before'
        const statements = before ? [write, syntax] : [syntax, write]
        const snapshot = project({
          'button.js': ['export let Button = () => 1', ...statements].join('\n'),
          'bar.js': "export { Button as Save, default as Other } from './button'",
          'app.tsx': screens,
        })
        const line = before ? 2 : 3
        const result = impact(snapshot, 'button.js', line)
        const pages = new Map<string, [string, number]>()
        if (kind !== 'shadowed') {
          pages.set('/dashboard', ['Panel', 2])
          if (before || form === 'live') pages.set('/audit', ['Audit', 3])
        }
        expectValue('write.propagation', result.pages, [...pages.keys()].sort())
        assert.deepEqual(
          result.direct.map((r) => [r.file, r.ownerName, r.line, r.usage]),
          [...pages.values()].map(([owner, line]) => ['app.tsx', owner, line, 'jsx']),
        )
        assert.deepEqual(
          result.paths.map(({ path }) => path.map((s) => s.symbol.name).join('/')).sort(),
          [...pages.values()].map(([owner]) => 'Button/' + owner).sort(),
        )
        assert.deepEqual(
          result.diagnostics.map((d) => [d.file, d.line, d.code]),
          kind === 'conditional' ? [['button.js', line, 'unknown-write']] : [],
        )
        if (kind === 'conditional') return assert.equal(result.status, 'incomplete')
        assert.equal(result.status, pages.size ? 'matched' : 'zero')
      })
    }
  }
}

await test('L17 · erased computed keys and runtime keys inside TS expressions', () => {
  const snapshot = project({
    'key.ts': "export const key = 'title'",
    'app.tsx': `import {key} from './key'
function Panel() {
  interface Props { [key]: string }
  interface Commands { [key](): void }
  return null
}
function Audit() {
  const props = { [key]: 1 } satisfies Record<string, number>
  return props.title
}
const routes = <>
  <Route path="/dashboard" element={<Panel/>}/>
  <Route path="/audit" element={<Audit/>}/>
</>`,
  })
  const result = impact(snapshot, 'key.ts', 'key')
  assert.equal(result.status, 'matched')
  expectValue('space.runtime', result.pages, ['/audit'])
  assert.deepEqual(
    result.direct.map((r) => [r.ownerName, r.line, r.usage]),
    [['Audit', 8, 'read']],
  )
})

for (const [id, name] of [
  ['L18', 'x-y'],
  ['L19', '*'],
  ['L20', ''],
] as const) {
  await test(`${id} · string name "${name}" survives import, alias and export selection`, () => {
    const snapshot = project({
      'button.js': `const Button = () => null; export {Button as "${name}"}`,
      'bridge.js': `import {"${name}" as Local} from './button'; export {Local as "${name}"}`,
      'bar.js': `export {"${name}" as Save} from './bridge'; export const Other = () => null`,
      'app.tsx': screens,
    })
    const result = exportImpact(snapshot, 'bridge.js', name)
    assert.equal(result.status, 'matched')
    expectValue('binding.exportUse', result.pages, ['/dashboard'])
    assert.deepEqual(
      result.direct.map((r) => [r.file, r.line, r.local]),
      [['app.tsx', 2, 'Save']],
    )
    assert.deepEqual(result.diagnostics, [])
  })
}

const captures = {
  'button.js': 'export const Button = () => 1; export default Button',
  'second.js': "import Local from './button'; export default Local",
  'left.js': "export {default as Save} from './second'",
  'bar.js': "export * from './left'; export * from './right'; export const Other = () => 2",
  'app.tsx': screens,
}

for (const [id, right] of [
  ['L21', "export {default as Save} from './button'"],
  ['L22', "export {default as Save} from './second'"],
  ['L23', "import Local from './second'; export {Local as Save}"],
] as const) {
  await test(`${id} · double capture beside ${right}`, () => {
    const snapshot = project({ ...captures, 'right.js': right })
    const result = exportImpact(snapshot, 'bar.js', 'Save')
    const conflict = id === 'L21'
    assert.equal(result.status, conflict ? 'incomplete' : 'matched')
    expectValue('write.capture', result.pages, conflict ? [] : ['/dashboard'])
    assert.deepEqual(
      result.direct.map((r) => [r.file, r.line, r.local]),
      conflict ? [] : [['app.tsx', 2, 'Save']],
    )
    assert.deepEqual(
      result.diagnostics.map((d) => [d.file, d.line, d.code]).sort(),
      conflict
        ? [
            ['app.tsx', 1, 'ambiguous-import'],
            ['bar.js', 1, 'ambiguous'],
          ]
        : [],
    )
    assert.deepEqual(exportImpact(snapshot, 'bar.js', 'Other').pages, ['/audit'])
  })
}

const gaps = [
  ['L24', 'await import("./button")', 'Dynamic import'],
  ['L25', 'import("./button").then(m => m.Button)', 'Dynamic import'],
  ['L26', 'const {Button} = await import("./button")', 'Dynamic import'],
  ['L27', '(await import("./button")).default', 'Dynamic import'],
  ['L28', 'React.lazy(() => import("./button"))', 'Dynamic import'],
  ['L29', 'import(`./${name}.js`)', 'Dynamic import'],
  ['L30', 'import(name)', 'Dynamic import'],
  ['L31', 'require("./button")', 'CommonJS require'],
  ['L32', 'function use(){const {Button}=require("./button")}', 'CommonJS require'],
  ['L33', 'require("./button").Button', 'CommonJS require'],
  ['L34', 'require(name)', 'CommonJS require'],
  ['L35', 'module.exports = value', 'CommonJS export'],
  ['L36', 'module.exports.x = value', 'CommonJS export'],
  ['L37', 'exports.x = value', 'CommonJS export'],
  ['L38', 'if (flag) exports.x = value', 'CommonJS export'],
  ['L39', 'import m = require("./button")', 'TSImportEqualsDeclaration'],
  ['L40', 'export = value', 'TSExportAssignment'],
] as const

for (const [id, code, message] of gaps) {
  await test(`${id} · ${code} reports a gap without inventing ESM consumers`, () => {
    const snapshot = project({
      'button.ts': 'export const Button = () => 1',
      'app.ts': 'const value = 1\n' + code + '\nfunction local(require){return require("x")}',
    })
    const result = impact(snapshot, 'button.ts', 'Button')
    assert.equal(result.status, 'incomplete')
    assert.deepEqual(result.pages, [])
    assert.deepEqual(result.direct, [])
    const expected: (string | number)[][] = [['app.ts', 2, 'unsupported', message]]
    if (id === 'L26') expected.push(['app.ts', 2, 'unsupported', 'Destructured top-level binding'])
    expectValue(
      'unknown.locations',
      result.diagnostics.map((d) => [d.file, d.line, d.code, d.message]).sort(),
      expected.sort(),
    )
  })
}

await test('L41 · JSON attributes and missing resource retain separate evidence', () => {
  const snapshot = project({
    'app.ts': `import data from './data.json'
  with { type: 'json' }
export const value = data`,
    'data.json': '{}',
  })
  const result = impact(snapshot, 'app.ts', 'value')
  assert.equal(result.status, 'incomplete')
  expectValue(
    'unknown.locations',
    result.diagnostics.map((d) => [d.file, d.line, d.code, d.message]).sort(),
    [
      ['app.ts', 1, 'unresolved-request', './data.json'],
      ['app.ts', 2, 'unsupported', 'Import attributes: type="json"'],
    ],
  )
})

await test('L42 · synthetic default cannot be established from a CommonJS module', () => {
  const snapshot = project({
    'button.cjs': 'const Button = () => null\nmodule.exports = Button',
    'bar.js': "export {default as Save} from './button.cjs'; export const Other = () => 1",
    'app.tsx': screens,
  })
  const result = impact(snapshot, 'button.cjs', 'Button')
  assert.equal(result.status, 'incomplete')
  assert.deepEqual(result.pages, [])
  assert.deepEqual(
    result.direct.map((r) => [r.file, r.line, r.usage]),
    [['button.cjs', 2, 'read']],
  )
  expectValue('unknown.locations', result.diagnostics.map((d) => [d.file, d.line, d.code]).sort(), [
    ['app.tsx', 1, 'unresolved-import'],
    ['bar.js', 1, 'unresolved-export'],
    ['button.cjs', 1, 'unknown-page'],
    ['button.cjs', 2, 'unsupported'],
  ])
  assert.deepEqual(exportImpact(snapshot, 'bar.js', 'Other').pages, ['/audit'])
})
