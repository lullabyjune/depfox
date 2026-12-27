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
export function analyzeFile(file: string, code: string, emit: (tag: Tag) => void): LocalSummary {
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
  // 闭包中的别名使用可能写在初始化语句之前。
  for (const [id, offset] of mod.aliasOffsets) {
    const initializer = mod.offsets.get(offset)
    if (initializer !== undefined) mod.summary.references[id]!.aliasOf = initializer
  }
  return mod.summary
}
