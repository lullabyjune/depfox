import { parse } from '@babel/parser'
import traverseModule from '@babel/traverse'
import * as t from '@babel/types'
import { identifier } from './references.ts'
import { analyzeTag } from './jsx.ts'
import { Module } from './declarations.ts'
import { commonJsExport } from './writes.ts'
import { DynamicReads } from './members.ts'
import { unwrap } from './typescript.ts'
import type { LocalSummary, Tag } from './contract.ts'
import type { DeclarationDoc } from '@depfox/core'
import { documents } from './documentation.ts'

// The ESM loader exposes Babel 7's CommonJS exports as a namespace.
const traverse =
  typeof traverseModule === 'function'
    ? traverseModule
    : (traverseModule as { default: typeof traverseModule }).default

function syntax(file: string, code: string) {
  return parse(code, {
    sourceType: 'unambiguous',
    plugins: [
      ...(/\.[cm]?tsx?$/.test(file) ? ['typescript' as const] : []),
      ...(/\.[cm]?ts$/.test(file) ? [] : ['jsx' as const]),
      'importAttributes',
      'decorators-legacy',
    ],
  })
}

/** 在一次文件遍历中提取绑定和插件事件。产物只含表和局部编号，不持有整棵 Babel AST。 */
export function analyzeFile(
  file: string,
  code: string,
  emit: (tag: Tag) => void,
  document?: (doc: DeclarationDoc) => void,
): LocalSummary {
  const mod = new Module(file)
  const reads = new DynamicReads()
  let ast
  try {
    ast = syntax(file, code)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const line = (error as SyntaxError & { loc: { line: number } }).loc.line
    mod.summary.failed = true
    mod.summary.diagnostics.push({
      file,
      line,
      end: line,
      code: 'parse-error',
      message: error.message,
    })
    return mod.summary
  }
  traverse(ast, {
    Program: (path) => mod.collectStatements(path),
    JSXOpeningElement: (path) => analyzeTag(mod, path, emit),
    MemberExpression: (path) => reads.member(path),
    OptionalMemberExpression: (path) => reads.member(path),
    ObjectProperty: (path) => reads.pattern(path),
    ReferencedIdentifier(path) {
      if (path.isIdentifier()) identifier(mod, path)
    },
    AssignmentExpression({ node, scope }) {
      if (commonJsExport(node.left, scope)) mod.report(node.left, 'CommonJS export')
    },
    UpdateExpression({ node, scope }) {
      if (commonJsExport(node.argument, scope)) mod.report(node.argument, 'CommonJS export')
    },
    'CallExpression|OptionalCallExpression'(path) {
      if (!path.isCallExpression() && !path.isOptionalCallExpression()) return
      const callee = unwrap(path.node.callee)
      if (t.isImport(callee)) mod.report(callee, 'Dynamic import')
      if (t.isIdentifier(callee, { name: 'require' }) && !path.scope.hasBinding('require'))
        mod.report(callee, 'CommonJS require')
    },
  })
  reads.attach(mod)
  if (document) documents(mod, ast, document)
  // 闭包中的别名使用可能写在初始化语句之前。
  for (const [id, offset] of mod.aliasOffsets) {
    const initializer = mod.offsets.get(offset)
    if (initializer !== undefined) mod.summary.references[id]!.aliasOf = initializer
  }
  return mod.summary
}

// 差异两端的文档归属必须复用语言绑定。即使标签和实现挤在同一行，
// 也只有去除注释和位置后两侧语法完全一致，才可认作纯元数据变更。
const trivia = new Set([
  'start',
  'end',
  'loc',
  'extra',
  'innerComments',
  'leadingComments',
  'trailingComments',
])

// 保留文档所在行的可执行部分。混合编辑时只过滤文档，同行的函数仍需逐字对比。
// 从右向左移除，保证同一行多个块的列号一直指向原始源码。
function withoutDocumentation(ast: t.File, code: string) {
  const lines = code.split(/\r\n|[\n\r\u2028\u2029]/)
  const replacements = new Map<number, string>()
  const comments = ast.comments ?? []
  for (const comment of comments.slice().reverse()) {
    if (comment.type !== 'CommentBlock' || !comment.value.startsWith('*') || !comment.loc) continue
    const { start, end } = comment.loc
    for (let line = start.line; line <= end.line; line++) {
      const text = replacements.get(line) ?? lines[line - 1]!
      const prefix = line === start.line ? text.slice(0, start.column) : ''
      const suffix = line === end.line ? text.slice(end.column) : ''
      if (!prefix.trim()) {
        replacements.set(line, suffix.trimStart())
        continue
      }
      replacements.set(line, suffix.trim() ? prefix + ' ' + suffix : prefix.trimEnd())
    }
  }
  return replacements
}

export function readDocumentation(file: string, code: string) {
  const mod = new Module(file)
  const docs: DeclarationDoc[] = []
  try {
    const ast = syntax(file, code)
    traverse(ast, {
      Program(path) {
        mod.collectStatements(path)
        path.skip()
      },
    })
    documents(mod, ast, (doc) => docs.push(doc))
    const syntaxTree = JSON.stringify(ast.program, (key, value: unknown) =>
      trivia.has(key) ? undefined : value,
    )
    return { docs, syntaxTree, codeLines: withoutDocumentation(ast, code) }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    // 无法证明两侧等价。由常规变更流程报告当前或旧侧的解析缺口。
    return undefined
  }
}
