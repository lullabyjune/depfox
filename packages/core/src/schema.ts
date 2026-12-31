import { z } from 'zod'
import { SCHEMA_VERSION } from './model.ts'
import type {
  Snapshot,
  Changes,
  SymbolId,
  ReferenceId,
  ImportId,
  ExportId,
  RequestId,
} from './model.ts'

const index = z.int().nonnegative()
const line = z.int().positive()
const name = z.string().min(1)
const exportName = z.string()
const file = name.refine(
  (s) =>
    !s.includes('\\') &&
    !s.startsWith('/') &&
    !s.split('/').some((part) => ['.', '..', ''].includes(part)) &&
    !/^[A-Za-z]:/.test(s),
  'Expected repository-relative path',
)
const root = z.union([z.literal('.'), file])
const location = { file, line, end: line }
const space = z.enum(['value', 'type'])
const symbolId = index.transform((n) => n as SymbolId)
const importId = index.transform((n) => n as ImportId)
const refId = index.transform((n) => n as ReferenceId)
const requestId = index.transform((n) => n as RequestId)
const exportId = index.transform((n) => n as ExportId)
const diagnostic = z.strictObject({ ...location, code: name, message: name })
const selector = z.union([
  z.strictObject({ file, mode: z.literal('file') }),
  z.strictObject({ file, name, mode: z.enum(['export', 'declaration']).optional() }),
  z.strictObject({ file, name: z.literal(''), mode: z.literal('export') }),
  z.strictObject(location).refine((x) => x.line <= x.end),
])
const old = { ...location, name, kind: name, declaration: z.strictObject({ line, end: line }) }
const history = z
  .discriminatedUnion('mapped', [
    z.strictObject({
      ...old,
      mapped: z.literal(true),
      reason: z.literal('surviving-declaration'),
      symbol: symbolId,
    }),
    z.strictObject({
      ...old,
      mapped: z.literal(false),
      reason: z.enum(['missing-declaration', 'ambiguous-declaration', 'removed-declaration']),
    }),
  ])
  .refine(
    (x) =>
      x.line <= x.end &&
      x.declaration.line <= x.declaration.end &&
      x.declaration.line <= x.end &&
      x.declaration.end >= x.line,
  )

// 这里校验单条记录的形状、正整数行号与闭区间。依赖另一张表的约束交给 validate。
// 对外只声明解码结果，避免 SDK 使用者需要安装校验库及其类型声明。
type Decoder<T> = { parse(input: unknown): T }
const labels = z.array(
  z
    .strictObject({ key: name, name, line, end: line, declaration: name })
    .refine((x) => x.line <= x.end),
)
export const changeSchema: Decoder<Changes> = z
  .strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    snapshotId: name,
    base: name,
    mergeBase: name,
    head: name,
    worktree: z.boolean(),
    sourceId: name.optional(),
    metadata: z
      .array(z.strictObject({ file, before: labels, after: labels, only: z.boolean() }))
      .optional(),
    selectors: z.array(selector),
    diagnostics: z.array(diagnostic.refine((d) => d.line <= d.end)),
    history: z.array(history).optional(),
  })
  .refine(
    (x) => x.worktree === (x.sourceId !== undefined),
    'Workspace changes require a content ID',
  )

const request = {
  ...location,
  specifier: z.string(),
  specifierRange: z.strictObject({ line, end: line }).optional(),
  kind: z.enum(['import', 'side-effect', 'reexport']),
  packageRoot: root.optional(),
  entryField: name.optional(),
  reason: name.optional(),
  resolvedSpecifier: z.string().optional(),
}
const entry = { ...location, name: exportName, space }
const link = { file, name: exportName, steps: z.array(exportId) }
const reference = {
  ...location,
  id: refId,
  owner: symbolId,
  local: name,
  spelling: name.optional(),
  aliasOf: refId.optional(),
  dynamicReads: z
    .array(z.strictObject({ line, end: line }))
    .nonempty()
    .optional(),
  usage: z.enum(['jsx', 'read', 'call', 'type', 'member']),
}

/** 读写两端共用的快照结构。未知字段也要报错，防止丢掉新版本的证据后继续查询。 */
export const snapshotSchema: Decoder<Snapshot> = z.strictObject({
  meta: z.strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    snapshotId: name,
    revision: name.nullable(),
    source: z.strictObject({
      kind: z.enum(['workspace', 'commit']),
      head: name.nullable(),
      prefix: root,
      contentId: name,
    }),
    analysis: z.strictObject({ analyzer: name, language: name, plugins: z.array(name) }),
    roots: z.array(root).nonempty(),
    excluded: z.array(name),
    plugins: z.array(name),
    target: z.literal('default'),
  }),
  packages: z.array(z.strictObject({ root, name: name.nullable() })),
  files: z.array(z.strictObject({ file, hash: name, lines: line, packageRoot: root.nullable() })),
  symbols: z.array(
    z.strictObject({ ...location, id: symbolId, name, kind: name, space: space.optional() }),
  ),
  anchors: z.array(z.strictObject({ ...location, symbol: symbolId })),
  requests: z.array(
    z.discriminatedUnion('status', [
      z.strictObject({ ...request, status: z.literal('resolved'), target: file }),
      z.strictObject({
        ...request,
        status: z.enum(['external', 'unresolved', 'excluded']),
        target: z.null(),
      }),
    ]),
  ),
  imports: z.array(
    z.strictObject({
      ...location,
      id: importId,
      local: name,
      imported: exportName,
      namespace: z.boolean().optional(),
      space,
      request: requestId,
      source: symbolId.nullable(),
    }),
  ),
  exports: z.array(
    z.union([
      z.strictObject({
        ...entry,
        local: name,
        form: z.enum(['declaration', 'alias', 'capture']).optional(),
      }),
      z.strictObject({
        ...entry,
        request: requestId,
        imported: exportName,
        star: z.literal(false).optional(),
      }),
      z.strictObject({
        ...entry,
        request: requestId,
        name: z.literal('*'),
        imported: z.literal('*'),
        star: z.literal(true),
      }),
    ]),
  ),
  links: z.array(
    z.discriminatedUnion('status', [
      z.strictObject({
        ...link,
        status: z.literal('linked'),
        source: symbolId,
        capture: exportId.optional(),
      }),
      z.strictObject({ ...link, status: z.enum(['ambiguous', 'unresolved']), source: z.null() }),
    ]),
  ),
  references: z.array(
    z.union([
      z.strictObject({ ...reference, via: z.null(), source: symbolId }),
      z.strictObject({ ...reference, via: importId, source: symbolId.nullable() }),
      z.strictObject({
        ...reference,
        usage: z.literal('plugin'),
        plugin: name,
        via: z.null(),
        source: symbolId,
      }),
    ]),
  ),
  edges: z.array(
    z.strictObject({
      from: symbolId,
      to: symbolId,
      rules: z
        .array(
          z.strictObject({
            evidence: refId,
            precision: z.enum(['declaration', 'widened']),
            target: z.literal('default'),
          }),
        )
        .nonempty(),
    }),
  ),
  facts: z.array(
    z.strictObject({
      ...location,
      kind: name,
      producer: name,
      contract: name.optional(),
      symbol: symbolId,
      evidence: refId.optional(),
      related: z.array(refId).nonempty().optional(),
      data: z.record(z.string(), z.json()),
    }),
  ),
  diagnostics: z.array(diagnostic),
})
