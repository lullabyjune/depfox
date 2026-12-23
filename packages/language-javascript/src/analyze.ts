import { parse } from '@babel/parser'
import traverseModule from '@babel/traverse'
import * as t from '@babel/types'
import { identifier } from './references.ts'
import { analyzeTag } from './jsx.ts'
import { Module } from './declarations.ts'
import { commonJsExport } from './writes.ts'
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

export function analyzeFile(file: string, code: string, emit: (tag: Tag) => void): LocalSummary {
  const mod = new Module(file)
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
    ReferencedIdentifier(path) {
      if (path.isIdentifier()) identifier(mod, path)
    },
    AssignmentExpression({ node, scope }) {
      if (commonJsExport(node.left, scope)) mod.report(node.left, 'CommonJS export')
    },
    UpdateExpression({ node, scope }) {
      if (commonJsExport(node.argument, scope)) mod.report(node.argument, 'CommonJS export')
    },
    CallExpression(path) {
      const { callee } = path.node
      if (t.isImport(callee)) mod.report(callee, 'Dynamic import')
      if (t.isIdentifier(callee, { name: 'require' }) && !path.scope.hasBinding('require'))
        mod.report(callee, 'CommonJS require')
    },
  })
  // A closure may precede its initializer in source order.
  for (const [id, offset] of mod.aliasOffsets) {
    const initializer = mod.offsets.get(offset)
    if (initializer !== undefined) mod.summary.references[id]!.aliasOf = initializer
  }
  return mod.summary
}
