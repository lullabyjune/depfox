import { verifyAnswer } from '../contracts/evidence.mjs'
import { expectValue } from '../contracts/scenario.mjs'
import assert from 'node:assert/strict'
import type { Diagnostic, GraphReader, Selector } from '@depfox/core'
import type { Example, Issue } from '../../samples/esm-matrix/case.ts'
import { cliImpact, components, impact, refs } from './project.ts'

function slot(c: Example, file: string, name: string) {
  return { file: c.id + '/' + file, name, mode: 'export' } as const
}

function source(c: Example) {
  if (Array.isArray(c.expected)) return c.expected[0]
  if (c.expected === 'A') return c.id.startsWith('I-') ? 'source.js' : 'a.js'
  if (c.expected === 'B') return 'b.js'
  if (c.expected === 'C') return 'bar.js'
  return null
}

// A public name can select a different declaration in the very same file.
// Derive the declaration from the frozen source forms, never from link tables.
function declarationName(c: Example) {
  if (Array.isArray(c.expected)) {
    const [, name] = c.expected
    if (name !== 'default') return name
    if (c.id === 'S27') return 'Button'
    if (['N08', 'N09', 'N10'].includes(c.id)) return 'default'
    return 'Main'
  }
  if (c.expected === 'C') return 'Save'
  if (!c.id.startsWith('I-')) return c.expected
  const form = c.id.split('-')[1]!
  if (['fn', 'variable'].includes(form)) return 'Save'
  if (['anonClass', 'anonFn', 'expression'].includes(form)) return 'default'
  return 'A'
}

function address(c: Example) {
  return {
    page: c.title ? '/p' : '/' + c.id,
    file: c.id + '/screen.tsx',
    line: c.title ? 3 : 4,
    mount: c.title ? 4 : 6,
  }
}

function issues(c: Example, linked: boolean) {
  const expected = [...(c.issues ?? [])]
  const selection: Issue[] = []
  if (!linked) {
    const status = c.expected === 'ambiguous' ? 'ambiguous' : 'unresolved'
    selection.push(['bar.js', 1, status])
    expected.push(['screen.tsx', 2, status + '-import'])
  }
  return { issues: [...expected, ...selection].sort(), selection }
}

export function expected(c: Example) {
  const { page, file, line, mount } = address(c)
  const target = source(c)
  const origin = target && c.id + '/' + target
  const used = !!(target && c.tag)
  const pages = used ? [page] : []
  const status = used ? 'matched' : 'zero'
  const direct = used ? [[file, line, 'Page', 'jsx', c.tag, c.query]] : []
  return {
    pages,
    origin: pages,
    sources: origin ? [origin] : [],
    bindings: target ? [[file, 2, c.query, c.tag ?? 'Render', used]] : [],
    status: target ? status : 'incomplete',
    refs: direct,
    forwards: target ? c.forwards : [],
    ...issues(c, !!target),
    components: c.tag ? [[file, line, origin]] : [],
    paths: used ? [[page, file, mount, origin, file, 'Page', line]] : [],
  }
}

function locations(c: Example, diagnostics: readonly Diagnostic[]) {
  return diagnostics
    .filter((d) => d.file.startsWith(c.id + '/'))
    .map((d) => [d.file.slice(c.id.length + 1), d.line, d.code])
    .sort()
}

export function observe(g: GraphReader, c: Example) {
  const pick = slot(c, 'bar.js', c.query)
  const hit = impact(g, [pick])
  const uses = refs(g, [pick])
  const page = components(g, address(c).page)
  const first = hit.origins[0]!
  const actual = {
    pages: hit.pages,
    origin: first.pages,
    sources: first.ids.map((id) => g.symbol(id).file),
    bindings: uses.bindings.map((b) => [b.file, b.line, b.imported, b.local, b.used]),
    status: first.status,
    refs: uses.direct.map((r) => [
      r.file,
      r.line,
      r.ownerName,
      r.usage,
      r.local,
      r.binding?.imported,
    ]),
    forwards: uses.forwards
      .filter((f) => f.file === pick.file)
      .map((f) => f.line)
      .sort((a, b) => a - b),
    issues: locations(c, hit.diagnostics),
    selection: locations(c, first.diagnostics),
    components: page.direct.map((r) => [r.file, r.line, r.component?.file ?? null]),
    paths: hit.paths.map(({ mount, path }) => [
      mount.data.path,
      mount.file,
      mount.line,
      path[0]?.symbol.file,
      path[1]?.symbol.file,
      path[1]?.symbol.name,
      path[1]?.via?.line,
    ]),
  }
  return { pick, hit, uses, page, actual }
}

function checkPath(g: GraphReader, { hit, uses, pick }: ReturnType<typeof observe>) {
  for (const { path, mount, root } of hit.paths) {
    assert.equal(path.length, 2)
    const [start, page] = path
    const ref = page!.via!
    assert.equal(start!.symbol.id, root)
    assert.equal(ref.source, root)
    assert.equal(ref.owner, page!.symbol.id)
    assert.equal(ref.id, uses.direct[0]!.id)
    assert.equal(g.request(ref.binding!.request).target, pick.file)
    assert.equal(mount.symbol, page!.symbol.id)
    assert.equal(g.reference(mount.evidence!).source, page!.symbol.id)
  }
}

function checkSiblings(g: GraphReader, c: Example) {
  const { page } = address(c)
  const button = (file: string, name = 'Button'): Selector => ({
    file: c.id + '/' + file,
    name,
    mode: 'declaration',
  })
  const first = button('main.js')
  const second = button('other.js')
  if (!Array.isArray(c.expected)) {
    assert.deepEqual(refs(g, [first]).direct, [])
    assert.deepEqual(refs(g, [second]).direct, [])
    return
  }
  const [file, name] = c.expected
  assert.deepEqual(impact(g, [slot(c, file, name)]).pages, [page])
  const negative = file === 'other.js' ? first : second
  assert.deepEqual(impact(g, [negative]).pages, [])
  if (name !== 'Badge') assert.deepEqual(impact(g, [button('main.js', 'Badge')]).pages, [])
}

export function verify(
  g: GraphReader,
  c: Example,
  snapshot: string,
  result: ReturnType<typeof observe>,
) {
  const { hit, pick, uses, page } = result
  const file = source(c)
  const identity = file ? [[c.id + '/' + file, declarationName(c)]] : []
  const ids = hit.origins[0]!.ids
  expectValue(
    'esm.identity',
    ids.map((id) => [g.symbol(id).file, g.symbol(id).name]),
    identity,
  )
  verifyAnswer(g.snapshot, hit, [pick])
  verifyAnswer(g.snapshot, uses, [pick])
  verifyAnswer(g.snapshot, page)
  assert.deepEqual(
    page.mounts.map((m) => [m.data.path, g.symbol(m.symbol).file, g.symbol(m.symbol).name, m.line]),
    [[address(c).page, address(c).file, 'Page', address(c).mount]],
  )
  if (file && c.tag) {
    assert.equal(page.direct[0]!.id, uses.direct[0]!.id)
    assert.equal(page.direct[0]!.source, ids[0])
    assert.equal(hit.paths[0]!.root, ids[0])
  }
  assert.equal(hit.origins.length, 1)
  assert.equal(uses.origins.length, 1)
  assert.deepEqual(hit.origins[0]!.input, pick)
  assert.deepEqual(uses.origins[0]!.input, pick)
  assert.deepEqual(uses.origins[0]!.ids, hit.origins[0]!.ids)
  assert.equal(uses.origins[0]!.status, hit.origins[0]!.status)
  assert.deepEqual(uses.origins[0]!.diagnostics, hit.origins[0]!.diagnostics)
  assert.equal(hit.status, g.diagnostics.length ? 'incomplete' : hit.origins[0]!.status)
  assert.equal(uses.status, hit.status)
  assert.deepEqual(uses.direct, hit.direct)
  assert.deepEqual(uses.diagnostics, hit.diagnostics)
  checkPath(g, result)
  if (c.mixed) {
    const peer = slot(c, 'bar.js', 'Peer')
    assert.deepEqual(impact(g, [peer]).pages, ['/peer-' + c.id])
    assert.deepEqual(
      refs(g, [peer]).direct.map((r) => [r.line, r.ownerName, r.usage]),
      [[5, 'Audit', 'jsx']],
    )
  }
  if (c.title) {
    checkSiblings(g, c)
    assert.equal(hit.status, hit.origins[0]!.status)
    assert.deepEqual(cliImpact(snapshot, pick.file, pick.name), hit)
  }
  if (c.id === 'I-blank-named-alias' || c.id === 'I-literalStar-named-alias') {
    const name = c.id === 'I-blank-named-alias' ? '' : '*'
    const origin = slot(c, 'source.js', name)
    const command = cliImpact(snapshot, origin.file, name)
    assert.deepEqual(command.pages, [address(c).page])
    assert.deepEqual(command, impact(g, [origin]))
  }
}
