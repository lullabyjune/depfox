import type { NodePath } from '@babel/traverse'
import * as t from '@babel/types'
import type { ReferenceId, Reference } from '@depfox/core'
import type { Module } from './declarations.ts'

function erased(path: NodePath) {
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

function readUsage(path: NodePath): Reference['usage'] {
  // Interface keys can contain ordinary expressions outside Babel's TSType
  // nodes. A computed object key inside "satisfies" still executes at runtime.
  if (path.findParent(erased)) return 'type'
  const parent = path.parentPath
  if (parent?.isJSXOpeningElement()) return 'jsx'
  if (parent?.isCallExpression() && path.key === 'callee') return 'call'
  if (
    (parent?.isMemberExpression() || parent?.isOptionalMemberExpression()) &&
    path.key === 'object'
  )
    return 'member'
  if (parent?.isVariableDeclarator() && path.key === 'init' && t.isPattern(parent.node.id))
    return 'member'
  if (parent?.isAssignmentExpression() && path.key === 'right' && t.isPattern(parent.node.left))
    return 'member'
  return 'read'
}

function sourceOf(mod: Module, local: string, typeUse: boolean) {
  const type = mod.types.get(local)
  const value = mod.values.get(local)
  const via = mod.bindings.get(local)
  if (typeUse && type !== undefined) return { source: type, via: null }
  // A TS import type and a local value may share a spelling in the same scope.
  if (typeUse && via !== undefined && mod.summary.imports[via]!.space === 'type')
    return { source: null, via }
  if (value !== undefined) return { source: value, via: null }
  if (via !== undefined) return { source: null, via }
}

// Only unmodified lexical constants can carry the same binding all the way
// to a use. Keep every initializer so a plugin can claim just those reads.
export function traceAlias(path: NodePath, name: string) {
  let local = name
  let binding = path.scope.getBinding(name)
  const initializers = new Set<number>()
  while (binding && !binding.scope.path.isProgram()) {
    const decl = binding.path.node
    if (
      !t.isVariableDeclarator(decl) ||
      binding.kind !== 'const' ||
      !binding.constant ||
      !t.isIdentifier(decl.id) ||
      !t.isIdentifier(decl.init) ||
      initializers.has(decl.init.start!)
    )
      return
    initializers.add(decl.init.start!)
    local = decl.init.name
    binding = binding.path.scope.getBinding(local)
  }
  if (binding) return { local, initializers: [...initializers].reverse() }
}

export function reference(mod: Module, path: NodePath, name: string) {
  // Simple default captures belong to the export table, including erased
  // TS exports. Only references inside declarations/effects need an owner.
  const ownerPath = path.find((p) => mod.owners.has(p.node))
  if (!ownerPath) return
  const owner = mod.owners.get(ownerPath.node)!
  const usage = readUsage(path)
  const binding = path.scope.getBinding(name)
  let local = name
  let initializer: number | undefined
  if (binding && !binding.scope.path.isProgram()) {
    if (usage === 'type' || binding.kind === 'param') return
    const alias = traceAlias(path, name)
    if (!alias) {
      if (usage === 'jsx') mod.report(path.node, 'Cannot trace JSX binding ' + name, 'unknown-jsx')
      return
    }
    // A read such as <Panel value={P}/> still matters even if P is also a mount.
    local = alias.local
    initializer = alias.initializers.at(-1)
  }
  const source = sourceOf(mod, local, usage === 'type')
  if (!source) return
  if (
    source.via !== null &&
    mod.summary.imports[source.via]!.space === 'type' &&
    usage !== 'type'
  ) {
    mod.report(path.node, 'Type-only import used as a value: ' + local, 'type-only-value')
    return
  }
  const id = mod.summary.references.length as ReferenceId
  mod.offsets.set(path.node.start!, id)
  if (initializer !== undefined) mod.aliasOffsets.set(id, initializer)
  const spelling = local === name ? {} : { spelling: name }
  mod.summary.references.push({
    ...mod.at(path.node),
    id,
    owner,
    local,
    ...spelling,
    usage,
    ...source,
  })
}

export function identifier(mod: Module, path: NodePath<t.Identifier>) {
  const parent = path.parentPath
  if (parent.isExportSpecifier()) return
  if (path.key === 'id' && (parent.isTSTypeAliasDeclaration() || parent.isTSInterfaceDeclaration()))
    return
  if (
    path.key === 'key' &&
    (parent.isTSPropertySignature() || parent.isTSMethodSignature()) &&
    !parent.node.computed
  )
    return
  reference(mod, path, path.node.name)
}
