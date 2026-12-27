import { exact, variants } from './plan.mjs'
// Independent fixture check using the TS compiler only; not a DepFox consumer.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, relative } from 'node:path'
const root = resolve(process.argv[2])
import ts from 'typescript'
const model = JSON.parse(readFileSync(resolve(root, 'model.json'), 'utf8'))
const paths = readdirSync(resolve(root, 'src'), { recursive: true })
  .filter((p) => /\.tsx?$/.test(p))
  .map((p) => resolve(root, 'src', p))
const program = ts.createProgram(paths, {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noLib: true,
})
const checker = program.getTypeChecker()
function usages(path) {
  const source = program.getSourceFile(resolve(root, path))
  const children = []
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName
      if (tag.getText(source) !== 'Route') {
        let sym = checker.getSymbolAtLocation(tag)
        if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym)
        const decl = sym?.valueDeclaration ?? sym?.declarations?.[0]
        assert(decl, 'unresolved ' + tag.getText(source) + ' in ' + path)
        children.push(relative(root, decl.getSourceFile().fileName).replaceAll('\\', '/'))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return children.sort()
}
exact(
  variants,
  model.cases.map((c) => c.id),
  'positive cases',
)
const observed = new Set()
for (const c of model.cases) {
  let mask = 0
  let bit = 0
  for (let n = 0; n < 3; n++) {
    const p = 'src/' + c.id + '/N' + n + '.tsx'
    const actual = usages(p)
    const expected = [
      'src/Hub.tsx',
      ...c.links.filter(([from]) => from === n).map(([, to]) => 'src/' + c.id + '/N' + to + '.tsx'),
    ].sort()
    assert.deepEqual(actual, expected)
    for (let j = 0; j < 3; j++)
      if (j !== n) {
        if (actual.includes('src/' + c.id + '/N' + j + '.tsx')) mask |= 1 << bit
        bit++
      }
    assert.deepEqual(usages('src/' + c.id + '/Page' + n + '.tsx'), [p])
    const sf = program.getSourceFile(resolve(root, p))
    for (const stmt of sf.statements)
      if (ts.isImportDeclaration(stmt) && stmt.moduleSpecifier.text !== '../Hub') {
        const spec = stmt.importClause?.namedBindings?.elements?.[0]
        assert(spec)
        if (c.style === 'named') assert(!spec.propertyName)
        if (c.style === 'alias')
          assert(spec.propertyName && stmt.moduleSpecifier.text.startsWith('./N'))
        if (c.style === 'barrel')
          assert(spec.propertyName && stmt.moduleSpecifier.text === '../barrel')
      }
  }
  assert.equal(mask, c.mask)
  observed.add(mask === 0 ? 'empty' : c.style + ':' + mask)
  const src = program.getSourceFile(resolve(root, 'src', c.id, 'routes.tsx'))
  const routes = []
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(src) === 'Route') {
      const a = node.attributes.properties.find((x) => x.name?.getText(src) === 'path')
      const e = node.attributes.properties.find((x) => x.name?.getText(src) === 'element')
      const tag = e.initializer.expression.tagName
      const symbol = checker.getAliasedSymbol(checker.getSymbolAtLocation(tag))
      assert.equal(
        relative(root, symbol.valueDeclaration.getSourceFile().fileName).replaceAll('\\', '/'),
        'src/' + c.id + '/' + tag.getText(src) + '.tsx',
      )
      routes.push([a.initializer.text, tag.getText(src)].join(':'))
    }
    ts.forEachChild(node, visit)
  }
  visit(src)
  assert.deepEqual(
    routes.sort(),
    [0, 1, 2]
      .map((i) => '/' + c.id + '/' + i + ':Page' + i)
      .concat([0, 1].map((i) => '/' + c.id + '/shared:Page' + i))
      .sort(),
  )
}
assert.equal(observed.size, 190)
assert.equal(program.getSyntacticDiagnostics().length, 0)
console.log(
  JSON.stringify(
    {
      sourceFiles: paths.length,
      observedSemanticVariants: observed.size,
      modelRows: model.cases.length,
      barrelLines: readFileSync(resolve(root, 'src/barrel.ts'), 'utf8').trim().split('\n').length,
      diagnostics: program.getSyntacticDiagnostics().length,
    },
    null,
    2,
  ),
)
