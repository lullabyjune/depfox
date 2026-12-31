import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { snapshotSchema } from './schema.ts'
import {
  SCHEMA_VERSION,
  type ReadSnapshot,
  type ReadReference,
  type ReferenceId,
  type Snapshot,
} from './model.ts'
import { check, checkLinks } from './links.ts'

function checkAliases(s: ReadSnapshot) {
  const checked = new Set<ReferenceId>()
  for (const ref of s.references) {
    if (ref.aliasOf === undefined || checked.has(ref.id)) continue
    const chain = new Set<ReferenceId>()
    let current = ref
    while (current.aliasOf !== undefined && !checked.has(current.id)) {
      check(!chain.has(current.id), 'cyclic alias')
      chain.add(current.id)
      const prior = s.references[current.aliasOf]
      check(
        prior &&
          prior.file === current.file &&
          prior.usage === 'read' &&
          prior.local === current.local &&
          prior.source === current.source &&
          prior.via === current.via,
        'alias initializer',
      )
      current = prior
    }
    for (const id of chain) checked.add(id)
  }
}

// 引用的所有者、导入绑定与实际声明必须相互印证。只读索引以此为前提。
function checkReferences(s: ReadSnapshot, files: ReadonlyMap<string, number>) {
  checkAliases(s)
  const plugins = new Set(s.meta.plugins)
  for (const r of s.references) {
    const owner = s.symbols[r.owner]
    check(owner, 'reference owner')
    if (r.dynamicReads) {
      check(r.usage === 'call', 'dynamic reads require a call')
      // 同一个调用的返回值可以在更晚的语句或更早定义的闭包中消费。
      // 读取位置必须在同一份源码内，但不能强求落在调用所在行。
      const lines = files.get(r.file)!
      for (const site of r.dynamicReads)
        check(site.line <= site.end && site.end <= lines, 'dynamic read location')
    }
    if (r.source !== null) {
      const source = s.symbols[r.source]
      check(source, 'reference source')
      check(source.space !== 'type' || r.usage === 'type', 'type-only declaration used as a value')
    }
    if (r.usage === 'plugin') {
      check(plugins.has(r.plugin), 'reference producer')
      continue
    }
    check(owner.file === r.file, 'reference owner file')
    if (r.via !== null) {
      const binding = s.imports[r.via]
      check(
        binding?.file === r.file && binding.source === r.source && binding.local === r.local,
        'reference binding',
      )
      check(binding.space === 'value' || r.usage === 'type', 'type-only import used as a value')
      continue
    }
    const local = s.symbols[r.source]!
    check(local.file === r.file && local.name === r.local, 'local reference binding')
  }
}

/** 写入规则与加载校验共用同一判定，避免离线查询漏掉某一个已知的精度损失。 */
export function precision(ref: Pick<ReadReference, 'usage' | 'dynamicReads'>) {
  if (ref.usage === 'member' || ref.dynamicReads) return 'widened'
  return 'declaration'
}

// 声明对唯一，证据不丢失。同一行两次读取对应两个 ReferenceId。
function checkEdges(s: ReadSnapshot) {
  const evidence = new Set<ReferenceId>()
  const pairs = new Set<string>()
  for (const edge of s.edges) {
    const key = edge.from + ':' + edge.to
    check(s.symbols[edge.from] && s.symbols[edge.to] && !pairs.has(key), 'edge endpoints')
    pairs.add(key)
    for (const rule of edge.rules) {
      const ref = s.references[rule.evidence]
      check(
        ref && ref.source === edge.from && ref.owner === edge.to && ref.usage !== 'type',
        'rule evidence',
      )
      check(
        !evidence.has(ref.id) && rule.precision === precision(ref),
        'rule precision or duplicate evidence',
      )
      evidence.add(ref.id)
    }
  }
  for (const ref of s.references) {
    if (ref.source !== null && ref.usage !== 'type')
      check(evidence.has(ref.id), 'missing propagation rule')
  }
}

function checkFacts(s: ReadSnapshot) {
  const plugins = new Set(s.meta.plugins)
  check(plugins.size === s.meta.plugins.length, 'duplicate plugin')
  for (const fact of s.facts) {
    check(s.symbols[fact.symbol] && plugins.has(fact.producer), 'fact subject or producer')
    if (fact.related) {
      check(
        fact.evidence !== undefined && new Set(fact.related).size === fact.related.length,
        'related evidence',
      )
      // A different read of the same symbol can be an ordinary use. Only
      // initializer reads in the cited occurrence's alias chain belong here.
      const chain = new Set<ReferenceId>()
      let id = s.references[fact.evidence]?.aliasOf
      while (id !== undefined) {
        chain.add(id)
        id = s.references[id]!.aliasOf
      }
      check(
        chain.size === fact.related.length && fact.related.every((id) => chain.has(id)),
        'related reference',
      )
    }
    if (fact.evidence === undefined) continue
    const ref = s.references[fact.evidence]
    check(
      ref?.source === fact.symbol &&
        ref.file === fact.file &&
        ref.line >= fact.line &&
        ref.end <= fact.end,
      'fact evidence',
    )
  }
}

// 文件归属影响离线按包聚合，不能允许篡改为另一个存在但更远的祖先包。
function checkSource(s: ReadSnapshot) {
  const { source, revision } = s.meta
  if (source.kind === 'commit') check(revision && revision === source.head, 'commit identity')
  if (source.kind === 'workspace') check(revision === null, 'workspace identity')
  const packages = new Set(s.packages.map((p) => p.root))
  check(packages.size === s.packages.length, 'duplicate package')
  for (const { file, packageRoot } of s.files) {
    let dir = posix.dirname(file)
    while (!packages.has(dir) && dir !== '.') dir = posix.dirname(dir)
    check(packageRoot === (packages.has(dir) ? dir : null), 'file package owner')
  }
}

function checkLocations(s: ReadSnapshot) {
  checkSource(s)
  const files = new Map(s.files.map((f) => [f.file, f.lines]))
  check(files.size === s.files.length, 'duplicate file')
  for (const file of files.keys()) {
    check(
      s.meta.roots.some((root) => root === '.' || root === file || file.startsWith(root + '/')),
      'file outside roots',
    )
  }
  for (const records of [s.symbols, s.imports, s.references]) {
    records.forEach((row, i) => check(row.id === i, 'non-canonical ID'))
  }
  for (const records of [
    s.symbols,
    s.anchors,
    s.imports,
    s.requests,
    s.exports,
    s.references,
    s.facts,
    s.diagnostics,
  ]) {
    for (const row of records) {
      const lines = files.get(row.file)
      check(
        lines && row.line <= row.end && row.end <= lines,
        'location ' + row.file + ':' + row.line,
      )
    }
  }
  for (const anchor of s.anchors)
    check(s.symbols[anchor.symbol]?.file === anchor.file, 'anchor subject')
  return files
}

function checked(input: unknown): Snapshot {
  if (input && typeof input === 'object' && 'meta' in input) {
    const meta = input.meta
    if (
      meta &&
      typeof meta === 'object' &&
      'schemaVersion' in meta &&
      meta.schemaVersion !== SCHEMA_VERSION
    ) {
      throw new Error(
        'Unsupported snapshot version. Rebuild the snapshot using schema v' + SCHEMA_VERSION,
      )
    }
  }
  const s = snapshotSchema.parse(input)
  const files = checkLocations(s)
  checkLinks(s, files)
  checkReferences(s, files)
  checkEdges(s)
  checkFacts(s)
  return s
}

// 快照身份覆盖有序记录和插件附加的 JSON。只规范对象键序，数组顺序决定表内编号。
function identity(s: Snapshot) {
  const data = { ...s, meta: { ...s.meta, snapshotId: undefined } }
  const json = JSON.stringify(data, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const row = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(row)
        .sort()
        .map((key) => [key, row[key]]),
    )
  })
  return createHash('sha256').update(json).digest('hex')
}

function freeze(value: unknown) {
  if (!value || typeof value !== 'object') return
  for (const child of Object.values(value)) freeze(child)
  Object.freeze(value)
}

/** 仅写端能够签发内容标识。读取旧快照时不能重算并覆盖原有标识。 */
export function finalize(input: unknown): ReadSnapshot {
  const s = checked(input)
  s.meta.snapshotId = identity(s)
  freeze(s)
  return s
}

/** 先检查跨表关系，再核对外部声明的快照身份，最后冻结供多个查询共享。 */
export function validate(input: unknown): ReadSnapshot {
  const s = checked(input)
  check(s.meta.snapshotId === identity(s), 'snapshot identity mismatch')
  freeze(s)
  return s
}
