// Explicit, deterministic graph. No DepFox dependency.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
const root = resolve(process.argv[2] ?? 'mesh')
if (existsSync(root)) throw Error('refuse to overwrite corpus')
const write = (p, s) => {
  const f = resolve(root, p)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, s)
}
const N = 1200,
  block = 200,
  pkg = (i) => Math.floor(i / block),
  name = (i) => 'N' + String(i).padStart(4, '0'),
  file = (i) => `packages/p${pkg(i)}/src/${name(i)}.ts`
const edges = []
for (let i = 0; i < N; i++) {
  const ds = new Set()
  // Five coupled packages, plus an isolated sixth. 100-node plain chain.
  const min = i >= 1000 ? 1000 : 0
  if (i > min) ds.add(i - 1)
  if (i >= 100 && i < 1000) {
    for (const k of [7, 17, 31, 73]) if (i - k >= 100) ds.add(i - k)
    if (i % 20 >= 1 && i % 20 < 19) ds.add(i + 1)
    if (i % 100 === 99) for (let k = i - 150; k < i; k++) if (k >= 0) ds.add(k)
  }
  if (i >= 350 && i < 470) ds.add(i + 1) // deliberately large SCC across workspace packages
  if ([199, 599, 799].includes(i)) ds.add(i + 1) // bidirectional workspace dependencies
  if (i >= 1000 && i % 10 > 0 && i % 10 < 9) ds.add(i + 1)
  for (const j of ds) if (j !== i) edges.push([i, j])
}
const pages = []
for (let i = 0; i < N; i += 25)
  pages.push({ id: i, path: '/app' + Math.floor(i / 200) + '/' + name(i) })
const model = {
  version: 1,
  nodes: Array.from({ length: N }, (_, i) => ({ i, name: name(i), file: file(i) })),
  edges,
  pages,
}
write(
  'package.json',
  JSON.stringify({
    private: true,
    workspaces: ['apps/*', 'packages/*'],
    dependencies: { 'react-router-dom': '6.0.0' },
  }),
)
for (let p = 0; p < 6; p++) {
  write(
    `packages/p${p}/package.json`,
    JSON.stringify({
      name: '@corp/p' + p,
      exports: { '.': './src/index.ts' },
      dependencies: Object.fromEntries(
        [
          ...new Set(edges.filter(([i, j]) => pkg(i) === p && pkg(j) !== p).map(([, j]) => pkg(j))),
        ].map((q) => ['@corp/p' + q, 'workspace:*']),
      ),
    }),
  )
  write(
    `packages/p${p}/src/index.ts`,
    model.nodes
      .filter((x) => pkg(x.i) === p)
      .map((x) => `export {${x.name}} from './${x.name}'`)
      .join('\n') + '\n',
  )
}
for (const n of model.nodes) {
  const deps = edges.filter(([i]) => i === n.i).map(([, j]) => j)
  const im = deps.map(
    (j) =>
      `import {${name(j)}} from '${pkg(j) === pkg(n.i) ? './' + name(j) : '@corp/p' + pkg(j)}'`,
  )
  const body = `export function ${n.name}(depth=0):number {if(depth<=0)return ${n.i};return ${deps.length ? deps.map((j) => name(j) + '(depth-1)').join('+') : String(n.i)}}`
  write(n.file, [...im, body].join('\n') + '\n')
}
for (let p = 0; p < 6; p++) {
  const list = pages.filter((x) => pkg(x.id) === p)
  write(
    `apps/app${p}/package.json`,
    JSON.stringify({
      name: 'app' + p,
      dependencies: { ['@corp/p' + p]: 'workspace:*', 'react-router-dom': '6.0.0' },
    }),
  )
  for (const q of list)
    write(
      `apps/app${p}/Page${q.id}.tsx`,
      `import {${name(q.id)}} from '@corp/p${p}'\nexport function Page${q.id}(){return <span>{${name(q.id)}()}</span>}\n`,
    )
  write(
    `apps/app${p}/routes.tsx`,
    [
      "import {Route} from 'react-router-dom'",
      ...list.map((q) => `import {Page${q.id}} from './Page${q.id}'`),
      `export function Routes(){return <>${list.map((q) => `<Route path="${q.path}" element={<Page${q.id}/>}/>`).join('')}</>}`,
    ].join('\n') + '\n',
  )
}
write('model.json', JSON.stringify(model, null, 2))
console.log({
  nodes: N,
  edges: edges.length,
  pages: pages.length,
  largestImports: Math.max(...model.nodes.map((n) => edges.filter(([i]) => i === n.i).length)),
})
