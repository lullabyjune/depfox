import * as t from '@babel/types'
import type { DeclarationDoc } from '@depfox/core'
import type { Module } from './declarations.ts'

// 文档只绑定模块级运行时声明。一个声明语句若同时声明多个名字，
// 不能凭顺序把整个注释块分给第一个名字，也不能复制给所有名字。
function owner(mod: Module, statement: t.Statement) {
  const node =
    t.isExportNamedDeclaration(statement) || t.isExportDefaultDeclaration(statement)
      ? statement.declaration
      : statement
  if (!node) return
  const supported =
    t.isFunctionDeclaration(node) || t.isClassDeclaration(node) || t.isVariableDeclaration(node)
  if (!supported || node.declare) return
  if (t.isVariableDeclaration(node) && node.declarations.length !== 1) return
  const item = t.isVariableDeclaration(node) ? node.declarations[0]! : node
  const local = mod.owners.get(item)
  if (local === undefined) return
  const declaration = mod.summary.symbols[local]!
  return { local, name: declaration.name }
}

/**
 * Babel 同时记录块注释和关联的 AST 节点。只认前置文档块，按源码顺序
 * 分发所有文档（包括没有合法声明的文档），不向插件暴露 AST 或代码。
 */
export function documents(mod: Module, ast: t.File, emit: (doc: DeclarationDoc) => void) {
  const comments = ast.comments?.filter((c) => c.type === 'CommentBlock' && c.value.startsWith('*'))
  if (!comments?.length) return
  const bindings = new Map<number, DeclarationDoc['declaration']>()
  for (const statement of ast.program.body) {
    const doc = statement.leadingComments?.at(-1)
    if (!doc || doc.type !== 'CommentBlock' || !doc.value.startsWith('*')) continue
    bindings.set(doc.start!, owner(mod, statement) ?? null)
  }
  for (const comment of comments) {
    emit({
      file: mod.file,
      line: comment.loc!.start.line,
      end: comment.loc!.end.line,
      text: comment.value,
      declaration: bindings.get(comment.start!) ?? null,
    })
  }
}
