import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
const root = resolve(process.argv[2] ?? 'boundary')
if (existsSync(root)) throw Error('refuse overwrite')
const write = (p, s) => {
  const f = resolve(root, p)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, s)
}
write(
  'package.json',
  JSON.stringify({ private: true, dependencies: { 'react-router-dom': '6.0.0' } }),
)
const cases = [
  {
    id: 'missing-file',
    imp: "import {Source} from './absent'",
    body: 'return <Source/>',
    diagnostics: [['app.tsx', 3, 'unresolved-request']],
  },
  {
    id: 'missing-export',
    imp: "import {Missing as Source} from './source'",
    body: 'return <Source/>',
    diagnostics: [['app.tsx', 3, 'unresolved-import']],
  },
  {
    id: 'namespace',
    imp: "import * as ns from './source'",
    body: 'return <ns.Source/>',
    diagnostics: [
      ['app.tsx', 3, 'unsupported-namespace'],
      ['app.tsx', 4, 'unsupported'],
    ],
  },
  {
    id: 'type-only-value',
    imp: "import type {Source} from './source'",
    body: 'return <Source/>',
    diagnostics: [['app.tsx', 4, 'type-only-value']],
  },
  {
    id: 'ambiguous-star',
    imp: "import {Source} from './barrel'",
    body: 'return <Source/>',
    files: {
      'barrel.ts': "export * from './source'\nexport * from './other'",
      'other.ts': 'export function Source(){return null}',
    },
    diagnostics: [['app.tsx', 3, 'ambiguous-import']],
  },
  {
    id: 'missing-dynamic',
    imp: "import {Source} from './source'",
    body: "return import('./source')",
    diagnostics: [['app.tsx', 4, 'unsupported']],
  },
  {
    id: 'commonjs',
    imp: "import {Source} from './source'",
    body: "return require('./source').Source",
    diagnostics: [['app.tsx', 4, 'unsupported']],
  },
  {
    id: 'broken-syntax',
    imp: "import {Source} from './source'",
    body: 'return null',
    files: { 'broken.ts': 'export const Broken = ;' },
    diagnostics: [['broken.ts', 1, 'parse-error']],
  },
  {
    id: 'unknown-external',
    imp: "import {Source} from '@missing/pkg'",
    body: 'return <Source/>',
    diagnostics: [['app.tsx', 3, 'unresolved-request']],
  },
  {
    id: 'unknown-route',
    imp: "import {Source} from './source'",
    body: 'return <Source/>',
    dynamicRoute: true,
    diagnostics: [['app.tsx', 6, 'unknown-route']],
    direct: 1,
  },
  {
    id: 'no-route',
    imp: "import {Source} from './source'",
    body: 'return <Source/>',
    noRoute: true,
    diagnostics: [],
    direct: 1,
  },
  {
    id: 'shadow',
    imp: "import {Source} from './source'",
    body: 'const Source=()=>null;return <Source/>',
    diagnostics: [['app.tsx', 4, 'unknown-jsx']],
  },
]
const rows = []
for (const c of cases) {
  const p = 'src/' + c.id
  write(
    p + '/source.tsx',
    'export function Source(){return null}\nexport function Other(){return null}\n',
  )
  for (const [name, text] of Object.entries(c.files ?? {})) write(p + '/' + name, text + '\n')
  const target = route(c)
  write(
    p + '/app.tsx',
    [
      "import {Route} from 'react-router-dom'",
      "import {Other} from './source'",
      c.imp,
      `function Target(){${c.body}}`,
      'function Audit(){return <Other/>}',
      `export function Routes(){return <>${target}<Route path="/${c.id}/audit" element={<Audit/>}/></>}`,
    ].join('\n') + '\n',
  )
  rows.push({
    id: c.id,
    source: p + '/source.tsx',
    app: p + '/app.tsx',
    diagnostics: c.diagnostics.map(([f, l, k]) => [p + '/' + f, l, k]),
    direct: c.direct ?? 0,
  })
}
write('model.json', JSON.stringify({ version: 1, rows }, null, 2))
console.log('rows', rows.length)

function route(c) {
  if (c.dynamicRoute) return '<Route path={getPath()} element={<Target/>}/>'
  if (c.noRoute) return ''
  return `<Route path="/${c.id}/target" element={<Target/>}/>`
}
