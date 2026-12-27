// Only runs deliberately. Never imported by the query harness.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { enumerate, nodes } from './model.mjs'
const root = resolve(process.argv[2] ?? 'corpus')
if (existsSync(root)) throw new Error('Use a new sample directory; never overwrite a frozen sample')
function write(path, body) {
  const file = resolve(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, body)
}
const cases = enumerate()
write(
  'package.json',
  JSON.stringify({ private: true, type: 'module', dependencies: { 'react-router-dom': '6.0.0' } }),
)
write('src/Hub.tsx', 'export function Hub(){ return null }\n')
write(
  'src/barrel.ts',
  cases
    .filter((c) => c.style === 'barrel')
    .flatMap((c) => nodes.map((n) => `export {N${n} as B${c.mask}N${n}} from './${c.id}/N${n}'`))
    .join('\n') + '\n',
)
for (const c of cases) {
  const folder = 'src/' + c.id
  for (const n of nodes) {
    const deps = c.links.filter(([from]) => from === n).map(([, to]) => to)
    const imports = ["import {Hub} from '../Hub'"]
    const uses = []
    for (const target of deps) {
      if (c.style === 'named') {
        imports.push(`import {N${target}} from './N${target}'`)
        uses.push(`<N${target} depth={depth-1}/>`)
      }
      if (c.style === 'alias') {
        imports.push(`import {N${target} as Alias${target}} from './N${target}'`)
        uses.push(`<Alias${target} depth={depth-1}/>`)
      }
      if (c.style === 'barrel') {
        imports.push(`import {B${c.mask}N${target} as Alias${target}} from '../barrel'`)
        uses.push(`<Alias${target} depth={depth-1}/>`)
      }
    }
    // Guard recursive render so the generated cyclic structures need not recurse indefinitely.
    write(
      folder + `/N${n}.tsx`,
      imports.join('\n') +
        `\nexport function N${n}({depth=1}){return <><Hub/>{depth>0 && <>${uses.join('')}</>}</>}\n`,
    )
    write(
      folder + `/Page${n}.tsx`,
      `import {N${n}} from './N${n}'\nexport function Page${n}(){return <N${n}/>}\n`,
    )
  }
  write(
    folder + '/routes.tsx',
    "import {Route} from 'react-router-dom'\n" +
      nodes.map((n) => `import {Page${n}} from './Page${n}'`).join('\n') +
      '\nexport function Routes(){return <>' +
      nodes.map((n) => `<Route path="/${c.id}/${n}" element={<Page${n}/>}/>`).join('') +
      `<Route path="/${c.id}/shared" element={<Page0/>}/><Route path="/${c.id}/shared" element={<Page1/>}/></>}\n`,
  )
}
write('model.json', JSON.stringify({ modelVersion: 1, cases }, null, 2))
console.log('Frozen', cases.length, 'cases in', root)
