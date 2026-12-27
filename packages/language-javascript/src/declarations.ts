import * as t from '@babel/types'
import type { NodePath } from '@babel/traverse'
import type { Location, SymbolId, ImportId, ReferenceId, RequestId } from '@depfox/core'
import type { LocalSummary } from './contract.ts'
import { collectEffect } from './writes.ts'
import { unwrap } from './typescript.ts'

export function location(file: string, node: t.Node): Location {
  return { file, line: node.loc!.start.line, end: node.loc!.end.line }
}
export function label(node: t.Identifier | t.StringLiteral) {
  return t.isIdentifier(node) ? node.name : node.value
}

// Type assertions disappear before evaluation. A wrapped identifier still
// captures its current value, whereas a call or arrow owns its own expression.
function capturedName(node: t.Node) {
  const value = unwrap(node)
  if (t.isIdentifier(value)) return value.name
}

/**
 * 每份源码拥有独立的声明表。先登记所有顶层名字，再把引用挂到最近的所有者。
 * 这里的编号仅在本文件有效，合并到快照时由引擎统一重定位。
 */
export class Module {
  readonly owners = new Map<t.Node, SymbolId>()
  readonly values = new Map<string, SymbolId>()
  readonly types = new Map<string, SymbolId>()
  readonly bindings = new Map<string, ImportId>()
  readonly offsets = new Map<number, ReferenceId>()
  readonly aliasOffsets = new Map<ReferenceId, number>()
  readonly summary: LocalSummary

  constructor(readonly file: string) {
    this.summary = {
      file,
      failed: false,
      symbols: [],
      requests: [],
      imports: [],
      exports: [],
      references: [],
      diagnostics: [],
      anchors: [],
      offsets: this.offsets,
    }
  }

  at = (node: t.Node) => location(this.file, node)

  report(node: t.Node, message: string, code = 'unsupported') {
    this.summary.diagnostics.push({ ...this.at(node), code, message })
  }

  private declare(node: t.Node, name: string, range = node, space: 'type' | 'value' = 'value') {
    const id = this.summary.symbols.length as SymbolId
    this.summary.symbols.push({ ...this.at(range), kind: node.type, id, name, space })
    const names = space === 'type' ? this.types : this.values
    names.set(name, id)
    this.owners.set(node, id)
  }

  private request(
    node: t.ImportDeclaration | t.ExportNamedDeclaration | t.ExportAllDeclaration,
    kind: LocalSummary['requests'][number]['kind'],
  ) {
    const source = node.source!
    const { line, end } = this.at(source)
    for (const attr of node.attributes ?? []) {
      const detail = label(attr.key) + '=' + JSON.stringify(attr.value.value)
      this.report(attr, 'Import attributes: ' + detail)
    }
    const id = this.summary.requests.length as RequestId
    this.summary.requests.push({
      ...this.at(node),
      kind,
      specifier: source.value,
      specifierRange: { line, end },
      status: 'unresolved',
      target: null,
    })
    return id
  }

  private collectImport(node: t.ImportDeclaration) {
    // 一个请求可以引入多个本地名。保留各自位置，才能区分修改来源与只改一个导入项。
    const request = this.request(node, node.specifiers.length ? 'import' : 'side-effect')
    for (const spec of node.specifiers) {
      let imported = 'default'
      if (t.isImportSpecifier(spec)) imported = label(spec.imported)
      const namespace = t.isImportNamespaceSpecifier(spec)
      if (namespace) imported = '*'
      const local = spec.local.name
      const type =
        node.importKind === 'type' || (t.isImportSpecifier(spec) && spec.importKind === 'type')
      const id = this.summary.imports.length as ImportId
      this.summary.imports.push({
        ...this.at(spec),
        id,
        request,
        local,
        imported,
        ...(namespace ? { namespace } : {}),
        space: type ? 'type' : 'value',
        source: null,
      })
      this.bindings.set(local, id)
    }
  }
  private collectExports(node: t.ExportNamedDeclaration | t.ExportAllDeclaration) {
    // 只有语法上的 export * 才走通配转发。引号中的 "*" 是合法的具名导出。
    const space = node.exportKind === 'type' ? 'type' : 'value'
    const entries = this.summary.exports
    if (t.isExportAllDeclaration(node)) {
      const request = this.request(node, 'reexport')
      entries.push({ ...this.at(node), space, request, star: true, name: '*', imported: '*' })
      return
    }
    const request = node.source ? this.request(node, 'reexport') : undefined
    for (const spec of node.specifiers) {
      if (!t.isExportSpecifier(spec)) {
        this.report(spec, spec.type)
        continue
      }
      const info = { ...this.at(spec), name: label(spec.exported), space } as const
      const local = label(spec.local)
      const kind = spec.exportKind === 'type' ? 'type' : space
      if (request === undefined) {
        entries.push({ ...info, space: kind, local, form: 'alias' })
        continue
      }
      entries.push({ ...info, space: kind, request, imported: local })
    }
  }

  private collect(statement: t.Statement) {
    if (t.isImportDeclaration(statement)) return this.collectImport(statement)
    if (t.isExportAllDeclaration(statement)) return this.collectExports(statement)
    const named = t.isExportNamedDeclaration(statement)
    const main = t.isExportDefaultDeclaration(statement)
    const node = named || main ? statement.declaration : statement
    if (!node && named) return this.collectExports(statement)
    if (!node) return
    const add = (item: t.Node, local: string, range: t.Node, space: 'type' | 'value' = 'value') => {
      this.declare(item, local, range, space)
      if (!main && !named) return
      this.summary.exports.push({
        ...this.at(range),
        space,
        name: main ? 'default' : local,
        local,
        form: 'declaration',
      })
    }
    if (t.isFunctionDeclaration(node) || t.isClassDeclaration(node))
      return add(node, node.id?.name ?? 'default', statement, node.declare ? 'type' : 'value')
    if (t.isVariableDeclaration(node)) {
      for (const decl of node.declarations) {
        if (!t.isIdentifier(decl.id)) {
          this.report(decl, 'Destructured top-level binding')
          continue
        }
        add(
          decl,
          decl.id.name,
          node.declarations.length === 1 ? statement : decl,
          node.declare ? 'type' : 'value',
        )
      }
      return
    }
    if (t.isTSInterfaceDeclaration(node) || t.isTSTypeAliasDeclaration(node))
      return add(node, node.id.name, statement, 'type')
    const captured = main ? capturedName(node) : undefined
    if (captured !== undefined) {
      this.summary.exports.push({
        ...this.at(statement),
        space: 'value',
        name: 'default',
        local: captured,
        form: 'capture',
      })
      return
    }
    if (main) return add(node, 'default', statement)
    if (t.isEmptyStatement(node)) return
    if (node.type.startsWith('TS')) this.report(node, node.type)
    this.declareEffect(node)
  }

  declareEffect(node: t.Node) {
    this.declare(node, '<module:' + node.start + '>')
  }

  collectStatements(program: NodePath<t.Program>) {
    // A module-level assignment may precede its declaration. Resolve it with
    // Babel's lexical scope after all module-local names have been collected.
    const effects: NodePath<t.Statement>[] = []
    for (const path of program.get('body')) {
      if (path.isExpressionStatement() || path.isBlockStatement() || path.isIfStatement()) {
        effects.push(path)
        continue
      }
      this.collect(path.node)
    }
    for (const effect of effects) collectEffect(this, effect)
    // 先导出、后导入同样合法。收齐符号后才能区分类型别名与运行时值捕获。
    for (const entry of this.summary.exports) {
      if (entry.local === undefined || entry.space === 'type' || this.values.has(entry.local))
        continue
      const via = this.bindings.get(entry.local)
      const binding = via === undefined ? undefined : this.summary.imports[via]
      if (binding ? binding.space !== 'type' : !this.types.has(entry.local)) continue
      entry.space = 'type'
      if (entry.form === 'capture') entry.form = 'alias'
    }
  }
}
