import type {
  DeclarationDoc,
  Diagnostic,
  FeatureLabel,
  LinkContext,
  MetadataChange,
  Plugin,
} from '@depfox/core'
import { readDocumentation, type Tag } from '@depfox/language-javascript'

type Label = FeatureLabel & {
  file: string
  local: number
  locations: { line: number; end: number }[]
}
type Report = (issue: Diagnostic) => void

const tag = /^\s*\*?\s*@feat(?:\s+(.*))?\s*$/u
const fields = /^([a-zA-Z0-9_][\w-]*(?:\.[a-zA-Z0-9_][\w-]*)*)\s+(.+)$/u

/** 在文档标签位置才解释 @feat。key 标识功能，名称仅用于显示，不参与传播。 */
function labels(doc: DeclarationDoc, report: Report) {
  const found = new Map<string, Label>()
  const { file, declaration } = doc
  for (const [offset, text] of doc.text.split(/\r\n|[\n\r\u2028\u2029]/).entries()) {
    const match = tag.exec(text)
    if (!match) continue
    const line = doc.line + offset
    const at = { file, line, end: line }
    const parsed = fields.exec(match[1]?.trim() ?? '')
    if (!parsed) {
      report({
        ...at,
        code: 'invalid-feature',
        message: 'Expected @feat <key> <name>, e.g. @feat order.submit 提交订单',
      })
      continue
    }
    const key = parsed[1]!,
      name = parsed[2]!
    if (!declaration) {
      report({
        ...at,
        code: 'unbound-feature',
        message: 'Feature ' + key + ' requires one top-level runtime declaration',
      })
      continue
    }
    const prior = found.get(key)
    if (prior && prior.name !== name) {
      report({
        ...at,
        code: 'conflicting-feature',
        message: 'Conflicting names for ' + key + ': ' + prior.name + ' / ' + name,
      })
      continue
    }
    const label = prior ?? {
      ...at,
      key,
      name,
      declaration: declaration.name,
      local: declaration.local,
      locations: [],
    }
    label.locations.push({ line, end: line })
    found.set(key, label)
  }
  return [...found.values()]
}

function attach(api: LinkContext, label: Label) {
  const { file, line, end, key, name, locations } = label
  const symbol = api.declaration(file, label.local)
  if (!symbol || symbol.name !== label.declaration || symbol.space === 'type') {
    api.report({
      file,
      line,
      end,
      code: 'unbound-feature',
      message: 'Cannot link ' + key + ' to ' + label.declaration,
    })
    return
  }
  api.addFact({
    file,
    line,
    end,
    symbol: symbol.id,
    kind: 'feature',
    contract: 'feature@1',
    data: { key, name, locations },
  })
}

/** 插件只提交绑定事实。两个声明即使使用完全相同的 key，也不会因此相互依赖。 */
export function features(): Plugin<Tag> {
  return {
    id: 'feature@1',
    source: '@depfox/plugin-feature',
    setup(on) {
      const pending: Label[] = []
      on.documentation((doc, api) => pending.push(...labels(doc, api.report)))
      on.link((api) => {
        for (const label of pending) attach(api, label)
      })
    },
  }
}

// 标签身份与行号无关。文件上游插入空行不该把后续所有功能误列为重新标记。
function changes(left: Label[], right: Label[]): FeatureLabel[] {
  const id = (l: Label) => JSON.stringify([l.key, l.name, l.declaration, l.locations.length])
  const prior = new Set(right.map(id))
  return left
    .filter((l) => !prior.has(id(l)))
    .map(({ key, name, line, end, declaration }) => ({ key, name, line, end, declaration }))
}

/** 查询旧侧已不存在的标注时使用与当前图同一套语言绑定和标签解析规则。 */
export function featureChanges(file: string, before: string, after: string) {
  if (!before.includes('@feat') && !after.includes('@feat')) return
  const old = readDocumentation(file, before)
  const current = readDocumentation(file, after)
  if (!old || !current) return
  const left = old.docs.flatMap((doc) => labels(doc, () => {}))
  const right = current.docs.flatMap((doc) => labels(doc, () => {}))
  const removed = changes(left, right)
  const added = changes(right, left)
  if (!removed.length && !added.length) return
  const change: MetadataChange = {
    file,
    before: removed,
    after: added,
    only: old.syntaxTree === current.syntaxTree,
  }
  return { change, before: old.codeLines, after: current.codeLines }
}
