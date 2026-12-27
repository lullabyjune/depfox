// Resolve the monorepo independently of DepFox. The hand-labelled table is the
// contract. This audit checks that the actual sources still implement it.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort()
const key = ({ file, name }) => file + '#' + name
const position = (n) => n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line + 1

function program(root) {
  const paths = {}
  const packages = join(root, 'packages')
  for (const name of readdirSync(packages)) {
    const pkg = JSON.parse(readFileSync(join(packages, name, 'package.json'), 'utf8'))
    paths[pkg.name] = [join(packages, name, pkg.source)]
  }
  const options = {
    noLib: true,
    types: [],
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    paths,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  }
  const apps = join(root, 'apps')
  const files = readdirSync(apps, { recursive: true })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => join(apps, f))
  // The generated JS workflows have their own exhaustive field audit. Here we
  // start at their public quotes, so only JS package entrypoints are needed.
  const host = ts.createCompilerHost(options)
  const load = host.getSourceFile.bind(host)
  host.getSourceFile = (file, ...args) => {
    if (file.endsWith('.js') && !file.endsWith('/index.js')) return
    return load(file, ...args)
  }
  const p = ts.createProgram(files, options, host)
  assert.deepEqual(
    p.getSyntacticDiagnostics().map((d) => d.messageText),
    [],
  )
  return p
}

function declarations(p, root) {
  const table = new Map()
  for (const sf of p.getSourceFiles()) {
    const file = relative(root, sf.fileName).replaceAll('\\', '/')
    for (const stmt of sf.statements) {
      const defs = ts.isVariableStatement(stmt) ? stmt.declarationList.declarations : [stmt]
      for (const d of defs) {
        if (!ts.isFunctionDeclaration(d) && !ts.isVariableDeclaration(d)) continue
        if (!d.name || !ts.isIdentifier(d.name)) continue
        table.set(d, { file, name: d.name.text })
      }
    }
  }
  return table
}

function usage(n) {
  const parent = n.parent
  if (ts.isCallExpression(parent) && parent.expression === n) return 'call'
  if (
    (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) &&
    parent.tagName === n
  )
    return 'jsx'
  if (ts.isPropertyAccessExpression(parent) && parent.expression === n) return 'member'
  return 'read'
}

function route(n, resolveName) {
  const attributes = new Map(
    n.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.text, a.initializer]),
  )
  const screen = attributes.get('element').expression
  const url = attributes.get('path')
  assert(ts.isStringLiteral(url) && ts.isJsxSelfClosingElement(screen))
  const def = resolveName(screen.tagName)
  assert(def && def.file.startsWith('apps/'), url.text)
  return [url.text, def]
}

function inspect(p, defs) {
  const checker = p.getTypeChecker()
  const edges = [],
    routes = new Map()
  function resolveName(n) {
    let s = checker.getSymbolAtLocation(n)
    if (s?.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s)
    return defs.get(s?.valueDeclaration)
  }
  for (const [d, owner] of defs) {
    if (owner.file.endsWith('.js')) continue
    function visit(n) {
      if (ts.isTypeNode(n) || ts.isJsxClosingElement(n)) return
      if (ts.isJsxSelfClosingElement(n) && n.tagName.getText() === 'Route') {
        const [url, def] = route(n, resolveName)
        assert(!routes.has(url), url)
        routes.set(url, def)
        return
      }
      if (ts.isIdentifier(n)) {
        const target = resolveName(n)
        if (target && n !== d.name)
          edges.push({ target, owner, usage: usage(n), line: position(n) })
      }
      ts.forEachChild(n, visit)
    }
    visit(d)
  }
  return { edges, routes }
}

// Walk from each screen back into its dependencies, in the opposite direction
// from Impact. An identical spelling in a different file is a different key.
function reachable(start, edges) {
  const seen = new Set([key(start)])
  for (const name of seen)
    for (const edge of edges) if (key(edge.owner) === name) seen.add(key(edge.target))
  return seen
}

function certifyQueries(gold, defs, edges, routes) {
  const screens = [...routes].map(([url, def]) => [url, reachable(def, edges)])
  for (const [id, q] of Object.entries(gold.queries)) {
    assert.equal([...defs.values()].filter((d) => key(d) === key(q)).length, 1, id)
    const pages = screens.filter(([, seen]) => seen.has(key(q))).map(([url]) => url)
    assert.deepEqual(pages.sort(), [...q.pages].sort(), id + ' independent impact')
    const direct = edges
      .filter((e) => key(e.target) === key(q))
      .map((e) => [e.owner.file, e.owner.name, e.line, e.usage])
    assert.deepEqual(
      sorted(direct),
      sorted(q.uses.map((s) => [s.file, s.owner, s.line, s.usage])),
      id + ' direct binding',
    )
  }
  for (const [url, expected] of Object.entries(gold.components)) {
    const actual = edges
      .filter((e) => key(e.owner) === key(routes.get(url)) && e.usage === 'jsx')
      .map((e) => [e.target.file, e.target.name, e.owner.name, e.line])
    assert.deepEqual(
      sorted(actual),
      sorted(expected.map((s) => [s.file, s.name, s.owner, s.line])),
      url,
    )
  }
}

// 仅检查自定义订单页的两个局部解构。按实际绑定找到初始化调用，
// 同名形参、内层遮蔽或读到另一个 Hook 的返回值，都不能用作本例的真值。
function destructuredCall(checker, defs, identifier, property) {
  assert(ts.isIdentifier(identifier))
  const element = checker.getSymbolAtLocation(identifier)?.valueDeclaration
  assert(element && ts.isBindingElement(element) && ts.isObjectBindingPattern(element.parent))
  assert.equal((element.propertyName ?? element.name).text, property)
  const decl = element.parent.parent
  assert(ts.isVariableDeclaration(decl) && decl.parent.flags & ts.NodeFlags.Const)
  const call = decl.initializer
  assert(call && ts.isCallExpression(call) && ts.isIdentifier(call.expression))
  const alias = checker.getSymbolAtLocation(call.expression)
  assert(alias && alias.flags & ts.SymbolFlags.Alias)
  const target = defs.get(checker.getAliasedSymbol(alias).valueDeclaration)
  assert(target)
  return key(target)
}

function verifyCustomRead(p, defs, edges, routes, gold) {
  const checker = p.getTypeChecker()
  const screen = routes.get('/custom')
  const [page] = [...defs].find(([, def]) => def === screen)
  const reads = []
  function visit(n) {
    if (ts.isElementAccessExpression(n)) reads.push(n)
    ts.forEachChild(n, visit)
  }
  visit(page)
  assert.equal(reads.length, 1, 'custom order dynamic read')
  const [read] = reads
  const detail = 'packages/order/detail.ts#useOrderDetail'
  assert.equal(destructuredCall(checker, defs, read.expression, 'price'), detail)
  assert.equal(
    destructuredCall(checker, defs, read.argumentExpression, 'field'),
    'packages/order/session.ts#useTenant',
  )

  // 金额来源沿三个真实的调用点追溯。告警标记动态读取，调用本身仍应保留 call。
  const pricing = 'packages/order/pricing.ts#usePricing'
  const chain = [key(screen), detail, pricing, key(gold.queries.salesBridge)]
  for (const [i, owner] of chain.slice(0, -1).entries()) {
    const calls = edges.filter(
      (e) => key(e.owner) === owner && key(e.target) === chain[i + 1] && e.usage === 'call',
    )
    assert.equal(calls.length, 1, owner)
  }
  const site = { file: screen.file, line: position(read) }
  for (const [id, query] of Object.entries(gold.queries))
    assert.deepEqual(query.widened ?? [], id === 'salesBridge' ? [site] : [], id + ' dynamic site')
}

// Resolve each accounting alias back to the selected numbered contract.
// The separate workflow audit checks those exports against their definition files.
function verifyPeriods(p, defs, gold) {
  const checker = p.getTypeChecker()
  const selected = []
  const sites = []
  for (const [d, owner] of defs) {
    if (owner.file !== 'apps/admin/period-close.tsx') continue
    function visit(n) {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const decl = checker.getSymbolAtLocation(n.expression)?.declarations?.[0]
        if (decl && ts.isImportSpecifier(decl)) {
          const imported = decl.propertyName?.text ?? decl.name.text
          if (/^review\d{3}$/.test(imported)) {
            const pkg = decl.parent.parent.parent.moduleSpecifier.text
            selected.push([owner.name, pkg, Number(imported.slice(6))])
            const url = Object.keys(gold.periods).find((p) => gold.routes[p] === owner.name)
            sites.push({ url, pkg: pkg.slice(5), name: imported, line: position(n.expression) })
          }
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(d)
  }
  const required = Object.entries(gold.periods).flatMap(([url, policy]) =>
    Object.entries(policy).map(([pkg, n]) => [gold.routes[url], '@ops/' + pkg, n]),
  )
  assert.equal(required.length, 8)
  assert.deepEqual(sorted(selected), sorted(required), 'historical contracts')
  return sites
}

export function auditOperations(root, gold) {
  const p = program(resolve(root))
  const defs = declarations(p, root)
  const periodSites = verifyPeriods(p, defs, gold)
  const { edges, routes } = inspect(p, defs)
  assert.deepEqual(
    [...routes].map(([url, d]) => [url, d.name]).sort(),
    Object.entries(gold.routes).sort(),
  )
  certifyQueries(gold, defs, edges, routes)
  verifyCustomRead(p, defs, edges, routes, gold)
  const q = gold.queries
  const ring = [q.approvalTier, q.escalate, q.carrierAppeal]
  for (const [i, owner] of ring.entries()) {
    const target = ring[(i + 1) % ring.length]
    assert(
      edges.some(
        (e) => key(e.target) === key(target) && key(e.owner) === key(owner) && e.usage === 'call',
      ),
    )
  }
  return {
    periodSites,
    mounts: Object.fromEntries(routes),
    hops: edges.map((e) => [key(e.target), key(e.owner), e.line, e.usage]),
    stats: {
      screens: routes.size,
      checkedOrigins: Object.keys(q).length,
      sites: edges.length,
      cycle: ring.map(key),
    },
  }
}
