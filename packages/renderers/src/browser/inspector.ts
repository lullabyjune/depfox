import type { ReadReference, ReadRequest, ReadLink, ReferenceId, SymbolId } from '@depfox/core'
import { location } from '../model.ts'
import {
  box,
  button,
  chip,
  el,
  factCard,
  fold,
  mono,
  note,
  pages,
  path,
  title,
  warning,
} from './dom.ts'
import type { Catalog, PickSymbol } from './catalog.ts'

function request(req: ReadRequest) {
  const target = req.status === 'resolved' ? req.target : (req.reason ?? req.status)
  const card = box('record', chip(req.kind), mono(req.specifier), path(location(req)))
  card.append(note(req.status + ' · ' + target))
  return card
}

export function link(c: Catalog, l: ReadLink) {
  const item = box('record', chip(l.status), mono(l.name), path(l.file))
  for (const id of l.steps) {
    const exit = c.exports.get(id)
    if (!exit) continue
    const label = exit.request !== undefined ? '转发 ' + exit.imported : '导出 ' + exit.local
    item.append(note(label + ' → ' + exit.name + ' · ' + location(exit)))
  }
  return item
}

function binding(c: Catalog, r: ReadReference) {
  const panel = box('binding')
  const b = r.via === null ? undefined : c.imports.get(r.via)
  if (b) {
    panel.append(chip('import'), mono(b.imported + ' → ' + b.local), path(location(b)))
    const req = c.requests.get(b.request)
    if (req) panel.append(request(req))
  }
  if (r.aliasOf !== undefined) {
    const alias = c.refs.get(r.aliasOf)
    if (alias) panel.append(note('别名来自 #' + alias.id + ' · ' + location(alias)))
  }
  return panel
}

// 图内核对引用时直接呈现绑定和转发，不再跳转到另一个对象。
export function impactReference(c: Catalog, id: ReferenceId) {
  const ref = c.refs.get(id)!
  const names: Record<string, string> = {
    member: '成员读取',
    call: '调用',
    read: '读取',
    jsx: '组件使用',
    plugin: '业务注册',
    construct: '实例化',
  }
  const proof = box(
    'proof',
    chip(names[ref.usage] ?? ref.usage),
    mono(ref.local),
    path(location(ref)),
  )
  const edge = c.rules.get(id)
  const rule = edge?.rules.find((item) => item.evidence === id)
  if (ref.via !== null || ref.aliasOf !== undefined) proof.append(binding(c, ref))
  if (ref.via !== null && ref.source !== null) {
    const b = c.imports.get(ref.via)!
    const req = c.requests.get(b.request)!
    for (const exit of c.exits.get(ref.source) ?? [])
      if (
        exit.file === req.target &&
        exit.name === b.imported &&
        c.exports.get(exit.steps[0]!)?.request !== undefined
      )
        proof.append(link(c, exit))
  }
  for (const read of ref.dynamicReads ?? [])
    proof.append(note('动态读取 ' + location({ ...read, file: ref.file })))
  const technical = box('record', note('使用者 ' + c.label(ref.owner)))
  if (ref.source !== null) technical.prepend(note('被引用 ' + c.label(ref.source)))
  if (edge && rule)
    technical.append(
      note(
        '传播边 #' + edge.from + ' → #' + edge.to + ' · ' + rule.precision + ' · ' + rule.target,
      ),
    )
  proof.append(fold('引用 #' + id, technical))
  return proof
}

export function inspectReference(c: Catalog, id: ReferenceId, pick: PickSymbol) {
  const ref = c.refs.get(id)
  if (!ref) return note('此引用超出局部数据范围，请查看完整依赖图。')
  const proof = box(
    'proof',
    title('引用 #' + ref.id),
    chip(ref.usage),
    mono(ref.local),
    path(location(ref)),
  )
  const source = ref.source
  if (source !== null) proof.append(button('被引用 ' + c.label(source), () => pick(source), 'link'))
  proof.append(button('使用者 ' + c.label(ref.owner), () => pick(ref.owner), 'link'))
  const edge = c.rules.get(id)
  if (!edge) proof.append(note('此引用没有传播规则'))
  if (edge) {
    const rule = edge.rules.find((item) => item.evidence === id)!
    proof.append(
      note(
        '传播边 #' + edge.from + ' → #' + edge.to + ' · ' + rule.precision + ' · ' + rule.target,
      ),
    )
  }
  for (const read of ref.dynamicReads ?? [])
    proof.append(note('动态读取 ' + location({ ...read, file: ref.file })))
  proof.append(binding(c, ref))
  return proof
}

export function symbolRecords(c: Catalog, id: SymbolId, pick: PickSymbol) {
  const facts = c.facts.get(id) ?? []
  const uses = c.uses.get(id) ?? []
  const exits = c.exits.get(id) ?? []
  const anchors = c.graph.anchors.filter((a) => a.symbol === id)
  const host = box('records')
  if (facts.length) host.append(fold('业务事实 · ' + facts.length, pages(facts, factCard), true))
  if (exits.length)
    host.append(
      fold(
        '公共出口与转发 · ' + exits.length,
        pages(exits, (e) => link(c, e)),
        true,
      ),
    )
  if (anchors.length)
    host.append(
      fold(
        '写入 · ' + anchors.length,
        pages(anchors, (a) => path(location(a))),
      ),
    )
  if (uses.length)
    host.append(
      fold(
        '声明内部引用 · ' + uses.length,
        pages(uses, (r) =>
          button(
            '#' + r.id + ' · ' + r.usage + ' ' + r.local + ' · ' + location(r),
            () => pick(id, r.id),
            'link',
          ),
        ),
      ),
    )
  return host
}

export function fileRecords(c: Catalog, file: string) {
  const requests = c.requestsIn.get(file) ?? []
  const issues = c.issues.get(file) ?? []
  const bindings = c.aliases.get(file) ?? []
  const exports = c.exportsIn.get(file) ?? []
  const panel = box('records')
  if (issues.length) panel.append(fold('文件诊断 · ' + issues.length, pages(issues, warning), true))
  if (requests.length)
    panel.append(fold('模块请求 · ' + requests.length, pages(requests, request), true))
  if (bindings.length)
    panel.append(
      fold(
        '导入绑定 · ' + bindings.length,
        pages(bindings, (b) =>
          box('record', chip(b.space), mono(b.imported + ' → ' + b.local), path(location(b))),
        ),
      ),
    )
  if (exports.length)
    panel.append(
      fold(
        '导出 · ' + exports.length,
        pages(exports, (e) =>
          box('record', mono(e.name), path(location(e)), el('pre', '', JSON.stringify(e, null, 2))),
        ),
      ),
    )
  return panel
}
