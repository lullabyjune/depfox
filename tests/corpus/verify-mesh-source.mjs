import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, relative } from 'node:path'
const root = resolve(process.argv[2] ?? 'mesh')
import ts from 'typescript'
const model = JSON.parse(readFileSync(resolve(root, 'model.json'), 'utf8'))
const files = readdirSync(root, { recursive: true })
  .filter((p) => /\.tsx?$/.test(p))
  .map((p) => resolve(root, p))
const paths = Object.fromEntries(
  Array.from({ length: 6 }, (_, i) => ['@corp/p' + i, ['packages/p' + i + '/src/index.ts']]),
)
const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noLib: true,
  baseUrl: root,
  paths,
})
const checker = program.getTypeChecker()
const byFile = new Map(model.nodes.map((n) => [n.file, n.i]))
function callTargets(file) {
  const sf = program.getSourceFile(resolve(root, file)),
    result = []
  for (const statement of sf.statements.filter(ts.isImportDeclaration)) {
    const names = statement.importClause.namedBindings.elements
    for (const item of names) {
      const symbol = (item.propertyName ?? item.name).text
      assert.match(symbol, /^N\d{4}$/)
      const pkg = 'p' + Math.floor(Number(symbol.slice(1)) / 200)
      const expected = file.startsWith('packages/' + pkg + '/') ? './' + symbol : '@corp/' + pkg
      assert.equal(statement.moduleSpecifier.text, expected, file + ' imports ' + symbol)
    }
  }
  function visit(node) {
    if (ts.isCallExpression(node)) {
      let sym = checker.getSymbolAtLocation(node.expression)
      if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym)
      const f = sym?.valueDeclaration?.getSourceFile().fileName
      assert(f, 'unresolved ' + node.expression.getText(sf) + ' in ' + file)
      result.push(byFile.get(relative(root, f).replaceAll('\\', '/')))
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return result.sort((a, b) => a - b)
}
const actual = []
for (const n of model.nodes) {
  const targets = callTargets(n.file)
  const expected = model.edges
    .filter(([i]) => i === n.i)
    .map(([, j]) => j)
    .sort((a, b) => a - b)
  assert.deepEqual(targets, expected, n.file)
  actual.push(...targets.map((j) => [n.i, j]))
}
const overlap = process.argv[3] === 'overlap'
for (const p of model.pages) {
  const targets = overlap && p.id === 1000 ? [0, 1000] : [p.id]
  assert.deepEqual(
    callTargets('apps/app' + Math.floor(p.id / 200) + '/Page' + p.id + '.tsx'),
    targets,
  )
}
for (let p = 0; p < 6; p++) {
  const sf = program.getSourceFile(resolve(root, 'apps/app' + p + '/routes.tsx'))
  const mounts = []
  function visit(n) {
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(sf) === 'Route') {
      const path = n.attributes.properties.find((x) => x.name?.getText(sf) === 'path').initializer
        .text
      const tag = n.attributes.properties.find((x) => x.name?.getText(sf) === 'element').initializer
        .expression.tagName
      let sym = checker.getSymbolAtLocation(tag)
      if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym)
      assert.equal(
        relative(root, sym.valueDeclaration.getSourceFile().fileName).replaceAll('\\', '/'),
        'apps/app' + p + '/' + tag.getText(sf) + '.tsx',
      )
      mounts.push([path, Number(tag.getText(sf).slice(4))])
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  assert.deepEqual(
    mounts,
    model.pages.filter((x) => Math.floor(x.id / 200) === p).map((x) => [x.path, x.id]),
  )
}
for (let i = 1; i < 100; i++) assert(actual.some(([a, b]) => a === i && b === i - 1))
assert.equal(program.getSyntacticDiagnostics().length, 0)
// Independently recovered topology: compute SCC and connectivity from actual call bindings.
const adj = Array.from({ length: model.nodes.length }, () => []),
  rev = adj.map(() => [])
for (const [i, j] of actual) {
  adj[i].push(j)
  rev[j].push(i)
}
const visited = new Set(),
  order = []
function dfs(i) {
  if (visited.has(i)) return
  visited.add(i)
  for (const j of adj[i]) dfs(j)
  order.push(i)
}
for (const n of model.nodes) dfs(n.i)
visited.clear()
const sizes = []
function collect(i) {
  if (visited.has(i)) return 0
  visited.add(i)
  return 1 + rev[i].reduce((s, j) => s + collect(j), 0)
}
for (const i of order.reverse()) if (!visited.has(i)) sizes.push(collect(i))
const result = {
  sourceFiles: files.length,
  actualCallEdges: actual.length,
  maxFunctionImports: Math.max(...adj.map((x) => x.length)),
  crossPackageEdges: actual.filter(([i, j]) => Math.floor(i / 200) !== Math.floor(j / 200)).length,
  cyclicSccs: sizes.filter((x) => x > 1).length,
  largestScc: Math.max(...sizes),
  chainLength: 100,
  barrelLines: Math.max(
    ...Array.from(
      { length: 6 },
      (_, i) =>
        readFileSync(resolve(root, 'packages/p' + i + '/src/index.ts'), 'utf8')
          .trim()
          .split('\n').length,
    ),
  ),
}
assert.deepEqual(result, {
  sourceFiles: 1260,
  actualCallEdges: 6960,
  maxFunctionImports: 151,
  crossPackageEdges: 724,
  cyclicSccs: 59,
  largestScc: 139,
  chainLength: 100,
  barrelLines: 200,
})
console.log(JSON.stringify(result))
