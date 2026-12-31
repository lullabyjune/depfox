import { inlineReport } from '../packages/renderers/inline.mjs'
import { build } from 'esbuild'
import ts from 'typescript'
import { dirname, resolve, relative } from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
import { recordDistribution } from './distribution.mjs'

const source = 'packages/cli/src'
const names = ['refs', 'components', 'impact', 'graph']
const consumers = names.map((name) => 'consumers/' + name)
const manifest = JSON.parse(ts.sys.readFile('packages/cli/package.json'))
const common = {
  define: { __DEPFOX_VERSION__: JSON.stringify(manifest.version) },
  metafile: true,
  plugins: [inlineReport()],
  bundle: true,
  platform: 'node',
  target: 'node22',
  outdir: 'packages/cli/dist',
  outbase: source,
  format: 'esm',
}
const cli = await build({
  ...common,
  entryPoints: [source + '/depfox.ts', source + '/runtime.ts'],
  external: ['./producer.js', './renderers.js', ...consumers.map((path) => './' + path + '.js')],
  banner: { js: '#!/usr/bin/env node' },
})
const producer = await build({
  ...common,
  entryPoints: ['producer', 'build'].map((name) => source + '/' + name + '.ts'),
  banner: {
    js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url)",
  },
})
const entries = ['index', 'build', 'runtime', 'renderers', ...consumers].map(
  (path) => source + '/' + path + '.ts',
)
const queries = await build({
  ...common,
  entryPoints: entries.filter(
    (path) => path !== source + '/build.ts' && path !== source + '/runtime.ts',
  ),
})
recordDistribution([cli, producer, queries], declarations(entries))

function declarations(entries) {
  const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, '.')
  const outDir = resolve(common.outdir, 'types')
  const files = new Map()
  const program = ts.createProgram(entries, {
    paths: {
      '@depfox/consumer-*': ['./packages/consumers/*/src/index.ts'],
      '@depfox/*': ['./packages/*/src/index.ts'],
    },
    ...options,
    rootDir: resolve('packages'),
    outDir,
    noEmit: false,
    declaration: true,
    emitDeclarationOnly: true,
  })
  const result = program.emit(undefined, (file, text) => {
    if (!file.endsWith('.d.ts')) return
    // Translate private workspace paths to sibling declarations inside the single published package.
    const contents = text
      .replace(/(['"])@depfox\/([\w-]+)\1/g, (_, quote, id) => {
        const internal = id.replace(/^consumer-/, 'consumers/')
        const path = relative(dirname(file), resolve(outDir, internal, 'src/index.js')).replaceAll(
          '\\',
          '/',
        )
        return quote + (path.startsWith('.') ? path : './' + path) + quote
      })
      .replace(/\.ts(['"])/g, '.js$1')
      // Inferred return types may use extensionless import("./peer") references.
      .replace(/import\((['"])(\.{1,2}\/[^'"]+)\1\)/g, (ref, quote, path) =>
        path.endsWith('.js') ? ref : 'import(' + quote + path + '.js' + quote + ')',
      )
    files.set(resolve(file), contents)
  })
  const diagnostics = [...ts.getPreEmitDiagnostics(program), ...result.diagnostics]
  if (diagnostics.length)
    throw new Error(
      diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'),
    )
  const published = new Set()
  for (const entry of entries)
    publish(
      resolve(outDir, relative('packages', entry).replace(/\.ts$/, '.d.ts')),
      files,
      published,
    )
  return published
}

// Follow the public declarations, never shipping parser internals or workspace-only type imports.
function publish(file, files, seen) {
  if (seen.has(file)) return
  seen.add(file)
  const text = files.get(file)
  if (!text) throw new Error('Missing declaration: ' + file)
  for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
    if (!fileName.startsWith('.'))
      throw new Error('Leaked external type ' + fileName + ' in ' + file)
    publish(resolve(dirname(file), fileName.replace(/\.js$/, '.d.ts')), files, seen)
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
