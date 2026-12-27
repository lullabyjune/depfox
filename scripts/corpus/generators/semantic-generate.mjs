import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
const root = resolve(process.argv[2] ?? 'semantic')
if (existsSync(root)) throw Error('refuse to overwrite corpus')
const write = (p, s) => {
  const f = resolve(root, p)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, s)
}
const decls = {
  function: 'export function Source(){return null}',
  arrow: 'export const Source=()=>null',
  value: 'export const Source=42',
  class: 'export class Source {}',
}
const bindings = ['named', 'alias', 'default', 'forward', 'star', 'directory']
const usages = ['jsx', 'jsx-twice', 'call', 'read', 'unused', 'shadow', 'type-only', 'bare']
const rows = [],
  excluded = []
write(
  'package.json',
  JSON.stringify({ private: true, dependencies: { 'react-router-dom': '6.0.0' } }),
)
for (const [decl, code] of Object.entries(decls))
  for (const binding of bindings)
    for (const usage of usages)
      for (const hops of [0, 2]) {
        const id = [decl, binding, usage, hops].join('-')
        // React component and callable examples are type-correct only for callable declarations.
        if (['value', 'class'].includes(decl) && ['jsx', 'jsx-twice', 'call'].includes(usage)) {
          excluded.push({ id, reason: 'not a callable component' })
          continue
        }
        // Bare side-effect has no binding form. Keep one canonical case per declaration and chain length.
        if (usage === 'bare' && binding !== 'named') {
          excluded.push({ id, reason: 'no import binding' })
          continue
        }
        const prefix = 'src/' + id
        const sourceFile = prefix + '/lib/index.tsx'
        const targetFile = prefix + '/app.tsx'
        let from = './lib/index',
          local = 'Use',
          clause = '{Source as Use}'
        if (binding === 'named') {
          local = 'Source'
          clause = '{Source}'
        }
        if (binding === 'default') clause = 'Use'
        if (binding === 'forward') {
          from = './barrel'
          clause = '{Forwarded as Use}'
          write(prefix + '/barrel.ts', "export {Source as Forwarded} from './lib/index'\n")
        }
        if (binding === 'star') {
          from = './barrel'
          write(prefix + '/barrel.ts', "export * from './lib/index'\n")
        }
        if (binding === 'directory') from = './lib'
        write(
          sourceFile,
          code +
            '\nexport const Other=()=>null\n' +
            (binding === 'default' ? 'export default Source\n' : ''),
        )
        const imp =
          usage === 'bare'
            ? `import '${from}'`
            : `import ${usage === 'type-only' ? 'type ' : ''}${clause} from '${from}'`
        const owner = hops ? 'Inner' : 'Target'
        const statement = {
          jsx: `return <${local}/>`,
          'jsx-twice': `return <><${local}/><${local}/></>`,
          call: `return ${local}()`,
          read: `void ${local};return null`,
          unused: 'return null',
          shadow: `return <${local}/>`,
          'type-only': `type T=typeof ${local};return null`,
          bare: 'return null',
        }[usage]
        const args = usage === 'shadow' ? `${local}:any` : ''
        const lines = [
          imp,
          "import {Other} from './lib/index'",
          "import {Route} from 'react-router-dom'",
          `function ${owner}(${args}){${statement}}`,
        ]
        if (hops) {
          lines.push('function Wrapper(){return <Inner/>}', 'function Target(){return <Wrapper/>}')
        }
        lines.push(
          'function Audit(){return <Other/>}',
          `export function Routes(){return <><Route path="/${id}/target" element={<Target/>}/><Route path="/${id}/audit" element={<Audit/>}/></>}`,
        )
        write(targetFile, lines.join('\n') + '\n')
        rows.push({ id, decl, binding, usage, hops, sourceFile, targetFile, owner, local, line: 4 })
      }
write('model.json', JSON.stringify({ version: 1, rows, excluded }, null, 2))
console.log({ rows: rows.length, excluded: excluded.length })
