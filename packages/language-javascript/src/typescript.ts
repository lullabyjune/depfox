import type { NodePath } from '@babel/traverse'
import * as t from '@babel/types'

/** 这些类型包装不会产生新的运行时值，取调用身份和追踪返回值时要同时跳过。 */
export function isTypeWrapper(node: t.Node) {
  return (
    t.isTSAsExpression(node) ||
    t.isTSSatisfiesExpression(node) ||
    t.isTSTypeAssertion(node) ||
    t.isTSNonNullExpression(node) ||
    t.isTSInstantiationExpression(node)
  )
}

export function unwrap(node: t.Node): t.Node {
  while (isTypeWrapper(node)) node = node.expression
  return node
}

// Interface keys and ambient class fields can contain ordinary value syntax that never runs.
export function erased(path: NodePath) {
  if (
    path.isTSType() ||
    path.isTSInterfaceBody() ||
    path.isTSExpressionWithTypeArguments() ||
    path.isTSDeclareMethod() ||
    path.isTSDeclareFunction() ||
    (path.isTSModuleDeclaration() && path.node.declare)
  )
    return true
  if (path.isClassProperty()) return Boolean(path.node.declare || path.node.abstract)
  if (path.isClassDeclaration()) return Boolean(path.node.declare)
  return false
}
