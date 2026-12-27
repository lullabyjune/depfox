import type { NodePath, Scope } from '@babel/traverse'
import * as t from '@babel/types'
import type { Module } from './declarations.ts'
import { erased, unwrap } from './typescript.ts'

/**
 * 从被索引的对象逆向找可能提供该值的调用。每个表达式只访问一次，
 * 使两条分支汇合到同一初始化器时只记一次读取，也能在循环别名处终止。
 * 不穿过重赋值或顶层变量，后者本身已有图节点和直接引用。
 */
function* callOffsets(value: t.Node, scope: Scope) {
  const pending = new Map([[value, scope]])
  for (const [expression, context] of pending) {
    const node = unwrap(expression)
    if (t.isCallExpression(node) || t.isOptionalCallExpression(node)) {
      const callee = unwrap(node.callee)
      if (t.isIdentifier(callee)) yield callee.start!
      continue
    }
    if (t.isAwaitExpression(node)) {
      pending.set(node.argument, context)
      continue
    }
    if (t.isMemberExpression(node) || t.isOptionalMemberExpression(node)) {
      pending.set(node.object, context)
      continue
    }
    if (t.isLogicalExpression(node)) {
      pending.set(node.left, context)
      pending.set(node.right, context)
      continue
    }
    if (t.isConditionalExpression(node)) {
      pending.set(node.consequent, context)
      pending.set(node.alternate, context)
      continue
    }
    if (!t.isIdentifier(node)) continue
    // 退回声明所在作用域，避免在读取处被同名参数遮蔽。
    const binding = context.getBinding(node.name)
    if (!binding?.constant || binding.scope.path.isProgram()) continue
    const declaration = binding.path.node
    if (!t.isVariableDeclarator(declaration) || !declaration.init) continue
    pending.set(declaration.init, binding.path.scope)
    if (!t.isPattern(declaration.id)) continue
    // {a = fallback(), b = other()} 中，a 的来源不包括 b 的默认值。
    t.traverseFast(declaration.id, (part) => {
      if (!t.isAssignmentPattern(part)) return
      if (t.getBindingIdentifiers(part.left)[node.name] === binding.identifier)
        pending.set(part.right, binding.path.scope)
    })
  }
}

function dynamic(expression: t.Node) {
  const key = unwrap(expression)
  if (t.isStringLiteral(key) || t.isNumericLiteral(key) || t.isBigIntLiteral(key)) return false
  if (t.isTemplateLiteral(key) && key.expressions.length === 0) return false
  return true
}

/**
 * 记录的是精度损失的位置。一次调用可能被多次索引，读取点不应冒充新的调用。
 * 闭包可以先于初始化器出现，所以等整份文件的引用编号稳定后再关联。
 */
export class DynamicReads {
  // 同一个解构键可能经默认值和初始值两路追到同一调用。只在单文件分析时
  // 用节点身份区分读取，写入摘要时立即投影成可序列化的位置。
  private readonly sites = new Map<number, Set<t.Node>>()

  private add(value: t.Node, scope: Scope, key: t.Node) {
    for (const offset of callOffsets(value, scope)) {
      const reads = this.sites.get(offset) ?? new Set<t.Node>()
      reads.add(key)
      this.sites.set(offset, reads)
    }
  }

  member(path: NodePath<t.MemberExpression | t.OptionalMemberExpression>) {
    const { node, parent, scope } = path
    if (!node.computed || !dynamic(node.property)) return
    if (path.findParent(erased)) return
    if (t.isAssignmentExpression(parent, { operator: '=' }) && parent.left === node) return
    this.add(node.object, scope, node.property)
  }

  pattern(path: NodePath<t.ObjectProperty>) {
    const { node } = path
    if (!node.computed || !dynamic(node.key) || !path.parentPath.isObjectPattern()) return
    if (path.findParent(erased)) return
    let pattern: NodePath = path.parentPath
    while (pattern.parentPath?.isObjectProperty() || pattern.parentPath?.isPattern()) {
      pattern = pattern.parentPath
      if (pattern.isAssignmentPattern()) this.add(pattern.node.right, pattern.scope, node.key)
    }
    const declaration = pattern.parentPath
    if (
      declaration?.isAssignmentExpression({ operator: '=' }) &&
      declaration.node.left === pattern.node
    )
      return this.add(declaration.node.right, declaration.scope, node.key)
    if (!declaration?.isVariableDeclarator() || !declaration.node.init) return
    this.add(declaration.node.init, declaration.scope, node.key)
  }

  attach(mod: Module) {
    for (const [offset, sites] of this.sites) {
      const id = mod.offsets.get(offset)
      if (id === undefined) continue
      const ref = mod.summary.references[id]!
      if (ref.usage !== 'call') continue
      ref.dynamicReads = Array.from(sites, (key) => ({
        line: key.loc!.start.line,
        end: key.loc!.end.line,
      }))
    }
  }
}
