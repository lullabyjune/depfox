import ts from 'typescript'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const read = (root, file) => readFileSync(join(root, file), 'utf8')
const expected = JSON.parse(readFileSync('samples/react-enterprise/expected.json', 'utf8'))
const range = (n) => Array.from({ length: n }, (_, i) => i)
const review = (i) => 'review' + String(i).padStart(3, '0')
const times = (v, a) => a.filter((x) => x === v).length

function inspect(root, file, text = read(root, file)) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
  assert.equal(sf.parseDiagnostics.length, 0, file)
  const statements = sf.statements
  const imports = statements.filter(ts.isImportDeclaration)
  const exports = statements.filter(
    (s) =>
      ts.isExportDeclaration(s) || s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  )
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('//')).length
  return { statements, imports, exports, lines }
}

function calls(node) {
  const found = []
  function visit(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) found.push(n.expression.text)
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

function checkBook(root, dir, pkg, channel) {
  const file = dir + 'book.js'
  const { imports, exports, lines } = inspect(root, file)
  assert.equal(imports.length, 128, file)
  assert.equal(exports.length, 129, file)
  assert(lines >= 1000, file)
  const dispatch = calls(exports.at(-1))
  assert.deepEqual(
    dispatch,
    range(128).map((i) => 'submit' + review(i).slice(-3)),
    file,
  )
  for (const i of range(128)) {
    const named = imports[i].importClause.namedBindings.elements[0]
    assert.equal(named.name.text, review(i))
    assert.equal(imports[i].moduleSpecifier.text, './' + review(i))
    assert.deepEqual(calls(exports[i]), [review(i)], file)
  }
  const entry = inspect(root, 'packages/' + pkg + '/index.js')
  assert.equal(entry.exports.length, 129)
  assert(entry.imports.some((x) => x.moduleSpecifier.text === './' + channel + '/book'))
  for (const i of range(128)) {
    const e = entry.exports[i]
    assert.equal(e.moduleSpecifier.text, './direct/' + review(i))
    assert.equal(e.exportClause.elements[0].name.text, review(i))
  }
  return { lines, imports: imports.length, exports: exports.length }
}

// Compare each declared transition with an actual call and the file imported
// by that name. A text-only import cannot certify a cycle or a diamond.
function transitions(source, file, i, peer) {
  const imported = new Map()
  for (const row of source.imports) {
    for (const symbol of row.importClause.namedBindings.elements)
      imported.set(symbol.name.text, row.moduleSpecifier.text)
  }
  const fn = source.exports[0]
  assert.equal(fn.name.text, review(i), file)
  const next = calls(fn)
    .filter((n) => n.startsWith('review'))
    .map((n) => [n, imported.get(n)])
  const required = []
  if (i % 16 === 0) required.push([review(i + 15), '@ops/' + peer])
  if (i >= 1) required.push([review(i - 1), './' + review(i - 1)])
  if (i >= 2) required.push([review(i - 2), './' + review(i - 2)])
  assert.deepEqual(next, required, file)
  assert.equal(times('post', calls(fn)), 1, file)
  return next.length
}

function verifyFields(source, file, width, groups) {
  const functions = new Map(
    source.statements.filter(ts.isFunctionDeclaration).map((f) => [f.name.text, f]),
  )
  assert.equal(functions.size, width * 4 + 1, file)
  const tables = source.statements.filter(ts.isVariableStatement)
  assert.equal(tables.length, 1)
  const entries = tables[0].declarationList.declarations[0].initializer.elements.map((e) => e.text)
  assert.equal(new Set(entries).size, width, file)
  assert.equal(entries.length, width, file)
  const workflow = source.imports.find((row) => row.moduleSpecifier.text === '@ops/workflow')
  const shared = new Set(workflow.importClause.namedBindings.elements.map((e) => e.name.text))
  const owners = []
  for (const entry of entries) {
    assert(entry.startsWith('post'))
    const field = entry.slice(4)
    const basis = 'basis' + field,
      permit = 'permit' + field,
      release = 'release' + field
    const steps = [basis, permit, release, entry]
    const targets = steps.map((name) => calls(functions.get(name)))
    const [calculated, checked, released, posted] = targets
    assert.deepEqual(posted, ['journal', release, permit], file)
    assert(checked.includes(basis) && released.includes(basis) && released.includes(permit), file)
    assert(calculated.includes('bounded'), file)
    for (const [i, name] of steps.entries()) {
      const names = targets[i].map((target) => {
        if (functions.has(target)) return target
        assert(shared.has(target), file)
        return '@ops/workflow:' + target
      })
      owners.push([name, names.sort()])
    }
  }
  // Group identical site lists to pass just the independent expectations to
  // the isolated process. Each file still has to satisfy its own full list.
  const key = JSON.stringify(owners)
  if (!groups.has(key)) groups.set(key, { owners, files: [] })
  groups.get(key).files.push(file)
  return entries.length
}

// Leave all imports and declarations intact. Only the call site changes.
function control(root) {
  const file = 'packages/sales/direct/review003.js'
  const body = read(root, file)
  const changed = body.replace('return review001(', 'return review002(')
  assert.notEqual(changed, body)
  const damaged = inspect(root, file, changed)
  assert.throws(
    () => transitions(damaged, file, 3, 'rebates'),
    (e) => e.code === 'ERR_ASSERTION' && e.message.includes(file),
  )
}
export function audit(root, profile) {
  const groups = new Map()
  const width = { daily: 4, pilot: 12, wide: 22, wide23: 23, wide24: 24, high: 84, capacity: 120 }[
    profile
  ]
  assert(width, profile)
  const channels = ['wide', 'wide23', 'wide24', 'capacity'].includes(profile)
    ? ['direct', 'partner', 'wholesale', 'overseas']
    : ['direct']
  const stats = {
    profile,
    books: 0,
    modules: 0,
    transitions: 0,
    fieldDiamonds: 0,
    reviewDiamonds: 0,
    crossPackageCycles: 0,
    maxCodeLines: 0,
  }
  for (const { packages } of expected.declaration.lanes) {
    for (const [i, pkg] of packages.entries()) {
      for (const channel of channels) {
        const dir = 'packages/' + pkg + '/' + channel + '/'
        const book = checkBook(root, dir, pkg, channel)
        stats.book = book
        stats.books++
        assert.equal(readdirSync(join(root, dir)).length, 129)
        for (const n of range(128)) {
          const file = dir + review(n) + '.js'
          const source = inspect(root, file)
          stats.modules++
          stats.transitions += transitions(source, file, n, packages[1 - i])
          stats.fieldDiamonds += verifyFields(source, file, width, groups)
          stats.maxCodeLines = Math.max(stats.maxCodeLines, source.lines, book.lines)
          // n -> n-1, n-2 -> n-3. All four calls are checked in transitions.
          if (n >= 3) stats.reviewDiamonds++
        }
      }
    }
    // Direct channel: each block of 16 has two opposite cross-package links
    // from its first review to its peer's last, plus both descending chains.
    stats.crossPackageCycles += 8
  }
  control(root)
  return { stats, groups: [...groups.values()] }
}
if (process.argv[1] === import.meta.filename)
  console.log(audit(resolve(process.argv[2]), process.argv[3]).stats)
