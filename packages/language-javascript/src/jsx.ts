import type { NodePath } from '@babel/traverse'
import * as t from '@babel/types'
import type { Module } from './declarations.ts'
import type { Tag, Attribute } from './contract.ts'
import { reference, traceAlias } from './references.ts'

function describeValue(path: NodePath, value: t.Node | null | undefined): Attribute {
  if (t.isStringLiteral(value)) return { literal: value.value }
  if (t.isConditionalExpression(value)) {
    const branches = [value.consequent, value.alternate]
    return { alternatives: branches.map((branch) => describeValue(path, branch)) }
  }
  if (t.isLogicalExpression(value)) {
    const branches = value.operator === '&&' ? [value.right] : [value.left, value.right]
    return { alternatives: branches.map((branch) => describeValue(path, branch)) }
  }
  const node = t.isJSXElement(value) ? value.openingElement.name : value
  if (!t.isIdentifier(node) && !t.isJSXIdentifier(node)) return {}
  const info: Attribute = t.isIdentifier(node) ? { identifier: node.start! } : { jsx: node.start! }
  const alias = traceAlias(path, node.name)
  if (alias?.initializers.length) info.initializers = alias.initializers
  return info
}

// 属性按书写顺序覆盖。展开可能替换前面的值，后续显式赋值则恢复确定性。
function describeAttributes(path: NodePath<t.JSXOpeningElement>) {
  const attributes = new Map<string, Attribute>()
  const uncertain = new Set<string>()
  for (const attr of path.node.attributes) {
    if (t.isJSXSpreadAttribute(attr)) {
      for (const key of attributes.keys()) uncertain.add(key)
      continue
    }
    if (!t.isJSXIdentifier(attr.name)) continue
    const key = attr.name.name
    // JSX evaluates props from left to right. An explicit later attribute
    // supersedes a spread, including when its new value cannot be inferred.
    uncertain.delete(key)
    const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value
    attributes.set(key, describeValue(path, value))
  }
  return { attributes, uncertain }
}

function provenance(
  mod: Module,
  path: NodePath,
  name: string,
): Pick<Tag, 'origin' | 'imported' | 'specifier'> {
  const binding = path.scope.getBinding(name)
  const origin = binding ? 'local' : 'unbound'
  const via = mod.bindings.get(name)
  if (via === undefined || !binding?.scope.path.isProgram() || mod.values.has(name))
    return { origin, imported: undefined, specifier: undefined }
  const imported = mod.summary.imports[via]!
  if (imported.space === 'type')
    return { origin: 'local', imported: undefined, specifier: undefined }
  const specifier = mod.summary.requests[imported.request]!.specifier
  return { origin: 'import', imported: imported.imported, specifier }
}

/** 向插件传递静态标签与词法来源。标签是否构成页面入口由对应插件判断。 */
export function analyzeTag(
  mod: Module,
  path: NodePath<t.JSXOpeningElement>,
  emit: (tag: Tag) => void,
) {
  const tag = path.get('name')
  if (tag.isJSXMemberExpression()) {
    mod.report(tag.node, 'JSX member')
    return
  }
  if (!tag.isJSXIdentifier()) return
  const name = tag.node.name
  if (!t.react.isCompatTag(name)) reference(mod, tag, name)
  const nested = !!path.parentPath.findParent(
    (p) => p.isJSXElement() && t.isJSXIdentifier(p.node.openingElement.name, { name }),
  )
  emit({
    ...mod.at(path.node),
    name,
    ...provenance(mod, path, name),
    ...describeAttributes(path),
    nested,
  })
}
