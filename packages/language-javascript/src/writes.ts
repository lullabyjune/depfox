import type { NodePath, Scope } from '@babel/traverse'
import * as t from '@babel/types'
import type { Module } from './declarations.ts'

export function commonJsExport(target: t.Node, scope: Scope): boolean {
  if (t.isIdentifier(target, { name: 'exports' })) return !scope.getBinding('exports')
  if (!t.isMemberExpression(target)) return false
  if (t.isIdentifier(target.object, { name: 'module' }) && !scope.getBinding('module')) {
    if (target.computed) return t.isStringLiteral(target.property, { value: 'exports' })
    return t.isIdentifier(target.property, { name: 'exports' })
  }
  return commonJsExport(target.object, scope)
}

// 用额外区间表示后续赋值。若扩展原声明的区间，会把夹在两者之间的无关语句也算进来。
function attachWrite(mod: Module, path: NodePath<t.Statement>, conditional: boolean) {
  if (!path.isExpressionStatement()) return false
  const expr = path.node.expression
  if (!t.isAssignmentExpression(expr) && !t.isUpdateExpression(expr)) return false
  const target = t.isAssignmentExpression(expr) ? expr.left : expr.argument
  // The expression visitor reports CommonJS at every nesting level.
  if (commonJsExport(target, path.scope)) return false
  if (t.isIdentifier(target)) {
    const binding = path.scope.getBinding(target.name)
    if (binding && !binding.scope.path.isProgram()) return false
    const symbol = mod.values.get(target.name)
    if (symbol !== undefined) {
      if (conditional)
        mod.report(target, 'Conditional module write: ' + target.name, 'unknown-write')
      mod.summary.anchors.push({ ...mod.at(path.node), symbol })
      mod.owners.set(path.node, symbol)
      return true
    }
  }
  mod.report(target, 'Top-level write cannot be attributed to a local declaration', 'unknown-write')
  return false
}

// Walk only module execution, never the deferred bodies of functions. Keep
// ordinary statements as separate owners when a block also writes a binding.
export function collectEffect(mod: Module, root: NodePath<t.Statement>) {
  const ordinary: t.Node[] = []
  const start = mod.summary.anchors.length
  function visit(path: NodePath<t.Statement>, conditional: boolean) {
    if (path.isBlockStatement()) {
      for (const statement of path.get('body')) visit(statement, conditional)
      return
    }
    if (!path.isIfStatement()) {
      if (!attachWrite(mod, path, conditional)) ordinary.push(path.node)
      return
    }
    const { test } = path.node
    const alternate = path.get('alternate')
    const first = mod.summary.anchors.length
    const condition = t.isBooleanLiteral(test) ? test.value : undefined
    const uncertain = conditional || condition === undefined
    if (condition !== false) visit(path.get('consequent'), uncertain)
    if (condition !== true && alternate.isStatement()) visit(alternate, uncertain)

    // A change to the condition affects its writes as well. Keep the test
    // separate from the body so sibling statements retain their own ranges.
    const range = mod.at(test)
    const writes = mod.summary.anchors.slice(first)
    const subjects = new Set(writes.map((write) => write.symbol))
    const covered = new Set(
      writes.filter((w) => w.line <= range.line && w.end >= range.end).map((w) => w.symbol),
    )
    for (const symbol of subjects) {
      if (!covered.has(symbol)) mod.summary.anchors.push({ ...range, symbol })
    }
    if (subjects.size === 1) {
      mod.owners.set(test, writes[0]!.symbol)
      return
    }
    ordinary.push(test)
  }
  visit(root, false)
  if (mod.summary.anchors.length === start) return mod.declareEffect(root.node)
  for (const node of ordinary) mod.declareEffect(node)
}
