import { semantics, exact } from './plan.mjs'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
const root = resolve(process.argv[2] ?? 'semantic')
import ts from 'typescript'
const model = JSON.parse(readFileSync(resolve(root, 'model.json'), 'utf8'))
const files = readdirSync(root, { recursive: true })
  .filter((p) => /\.tsx?$/.test(p))
  .map((p) => resolve(root, p))
const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noLib: true,
})
function declarationKind(decl) {
  if (ts.isFunctionDeclaration(decl)) return 'function'
  if (ts.isClassDeclaration(decl)) return 'class'
  return ts.isArrowFunction(decl.declarationList.declarations[0].initializer) ? 'arrow' : 'value'
}
function bindingKind(imp, spec) {
  if (!imp.importClause) return 'named'
  if (imp.importClause.name) return 'default'
  const request = imp.moduleSpecifier.text
  if (request === './barrel') return spec.propertyName?.text === 'Forwarded' ? 'forward' : 'star'
  if (request === './lib') return 'directory'
  return spec.propertyName ? 'alias' : 'named'
}
const checker = program.getTypeChecker()
const observed = new Set()
const { included, excluded } = semantics()
exact(
  included,
  model.rows.map((r) => r.id),
  'semantic source',
)
const byId = (a, b) => a.id.localeCompare(b.id)
assert.deepEqual([...model.excluded].sort(byId), excluded.sort(byId))
for (const row of model.rows) {
  const sf = program.getSourceFile(resolve(root, row.targetFile))
  const src = program.getSourceFile(resolve(root, row.sourceFile))
  const decl = src.statements[0]
  const declKind = declarationKind(decl)
  assert.equal(declKind, row.decl, row.id)
  const imp = sf.statements[0]
  assert(ts.isImportDeclaration(imp))
  const isType = imp.importClause?.isTypeOnly === true
  assert.equal(isType, row.usage === 'type-only')
  const spec = imp.importClause?.namedBindings?.elements?.[0]
  const form = bindingKind(imp, spec)
  assert.equal(form, row.binding)
  const owner = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name.text === row.owner)
  assert.equal(row.id, [declKind, form, row.usage, row.hops].join('-'))
  assert.equal(!!imp.importClause, row.usage !== 'bare')
  assert.equal(owner.parameters.length, row.usage === 'shadow' ? 1 : 0, row.id)
  const actual = []
  const localSites = []
  const shadowed = []
  function visit(n) {
    if (ts.isIdentifier(n) && n.text === row.local) {
      localSites.push(n)
      let sym = checker.getSymbolAtLocation(n)
      if (
        sym?.valueDeclaration === owner.parameters[0] &&
        owner.parameters.length &&
        ts.isJsxSelfClosingElement(n.parent)
      )
        shadowed.push(n)
      if (sym && sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym)
      const d = sym?.valueDeclaration ?? sym?.declarations?.[0]
      if (d && d.getSourceFile() === src) {
        if (ts.isJsxSelfClosingElement(n.parent) || ts.isJsxOpeningElement(n.parent))
          actual.push('jsx')
        if (ts.isCallExpression(n.parent) && n.parent.expression === n) actual.push('call')
        if (ts.isVoidExpression(n.parent)) actual.push('read')
        if (ts.isTypeQueryNode(n.parent)) actual.push('type')
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(owner.body)
  const expected = {
    jsx: ['jsx'],
    'jsx-twice': ['jsx', 'jsx'],
    call: ['call'],
    read: ['read'],
    'type-only': ['type'],
    unused: [],
    shadow: [],
    bare: [],
  }[row.usage]
  assert.deepEqual(actual, expected, row.id)
  assert.equal(shadowed.length, Number(row.usage === 'shadow'), row.id)
  assert.equal(localSites.length, expected.length + shadowed.length, row.id)
  const uses = imp.importClause?.name ?? spec?.name
  if (uses) {
    const binding = checker.getAliasedSymbol(checker.getSymbolAtLocation(uses))
    assert.equal(binding.valueDeclaration?.getSourceFile().fileName, src.fileName, row.id)
    assert.equal(binding.name, 'Source', row.id)
  }
  const names = sf.statements.filter(ts.isFunctionDeclaration).map((s) => s.name.text)
  assert.equal(names.includes('Wrapper'), row.hops === 2)
  observed.add([declKind, form, row.usage, row.hops].join(':'))
}
assert.equal(program.getSyntacticDiagnostics().length, 0)
assert.equal(observed.size, model.rows.length)
console.log(
  JSON.stringify(
    {
      sourceFiles: files.length,
      certifiedCombinations: observed.size,
      excluded: model.excluded.length,
      syntaxDiagnostics: 0,
    },
    null,
    2,
  ),
)
