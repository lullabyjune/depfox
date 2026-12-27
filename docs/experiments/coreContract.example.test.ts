// 仅验证手写数据经 JSON 往返后仍能表达约定，不模拟 Babel、Link 或查询引擎。
import assert from 'node:assert/strict'
import type {
  CodeSymbol, Edge, EdgeId, ExportId, ExportLink, FactId, FileId, ImportId,
  LinkId, LocationId, Reference, ReferenceId, RequestId, Snapshot, SymbolId,
} from './coreContract.ts'

// 样例是数字 ID 的输入边界。所有表从 0 开始，同一个数字在不同表中互不关联。
const webFile = 0 as FileId
const h5File = 1 as FileId
const barrel = 2 as FileId
const orders = 3 as FileId
const routes = 4 as FileId
const webButton = 0 as SymbolId
const h5Button = 1 as SymbolId
const orderPage = 2 as SymbolId
const auditPage = 3 as SymbolId
const webExport = 0 as ExportId
const h5Export = 1 as ExportId
const star = 2 as ExportId
const loadButton = 0 as RequestId
const forward = 1 as RequestId
const via = 0 as ImportId
const page = 0 as FactId
const loc = (value: number) => value as LocationId
const linkId = (value: number) => value as LinkId
const refId = (value: number) => value as ReferenceId
const web = 'erp/web'
const h5 = 'erp/h5'

function createSymbol(id: SymbolId, name: string, line: LocationId): CodeSymbol {
  return { id, origin: 'declaration', kind: 'function', name, location: line }
}

function createReference(index: number, line: LocationId, usage: 'jsx' | 'read'): Reference {
  return { id: refId(index), owner: orderPage, location: line, usage, via }
}

function createLink(
  id: LinkId, fileId: FileId, source: SymbolId, step: ExportLink['steps'][number], target: string,
): ExportLink {
  return {
    id, fileId, source, targets: [target], name: 'Button', space: 'value',
    status: 'resolved', steps: [step],
  }
}

function createEdge(index: number, from: SymbolId, target: string): Edge {
  return {
    id: index as EdgeId, from, to: orderPage,
    rules: [{
      basis: 'reference', mode: 'derive', input: [], output: [], targets: [target],
      evidence: [refId(0), refId(1), refId(2)],
    }],
  }
}

const example: Snapshot = {
  meta: {
    schemaVersion: 1, snapshotId: 'fixture-A', revision: 'fixture-revision',
    configHash: 'fixture-config', roots: ['apps/erp', 'packages/ui'], excluded: [],
    targets: [web, h5], plugins: [{ instanceId: 'routes', version: '1' }],
  },
  files: [
    { id: webFile, path: 'packages/ui/web.tsx', contentHash: 'web' },
    { id: h5File, path: 'packages/ui/h5.tsx', contentHash: 'h5' },
    { id: barrel, path: 'packages/ui/index.ts', contentHash: 'barrel' },
    { id: orders, path: 'apps/erp/orders.tsx', contentHash: 'orders' },
    { id: routes, path: 'apps/erp/routes.tsx', contentHash: 'routes' },
  ],
  locations: [
    { id: loc(0), fileId: webFile, startLine: 1, endLine: 3 },
    { id: loc(1), fileId: h5File, startLine: 1, endLine: 3 },
    { id: loc(2), fileId: barrel, startLine: 1, endLine: 1 },
    { id: loc(3), fileId: orders, startLine: 1, endLine: 1 },
    { id: loc(4), fileId: orders, startLine: 3, endLine: 6 },
    { id: loc(5), fileId: orders, startLine: 4, endLine: 4 },
    { id: loc(6), fileId: orders, startLine: 5, endLine: 5 },
    { id: loc(7), fileId: orders, startLine: 8, endLine: 8 },
    { id: loc(8), fileId: routes, startLine: 10, endLine: 10 },
  ],
  symbols: [
    createSymbol(webButton, 'Button', loc(0)), createSymbol(h5Button, 'Button', loc(1)),
    createSymbol(orderPage, 'OrderPage', loc(4)), createSymbol(auditPage, 'AuditPage', loc(7)),
  ],
  anchors: [],
  requests: [
    { id: loadButton, kind: 'import', specifier: '@company/ui', location: loc(3) },
    { id: forward, kind: 'reexport', specifier: './impl', location: loc(2) },
  ],
  requestTargets: [
    { requestId: loadButton, status: 'resolved', fileId: barrel },
    { requestId: forward, status: 'resolved', fileId: webFile, targets: [web] },
    { requestId: forward, status: 'resolved', fileId: h5File, targets: [h5] },
  ],
  imports: [
    { id: via, requestId: loadButton, location: loc(3), local: 'B', imported: 'Button', space: 'value' },
  ],
  exports: [
    { id: webExport, kind: 'local', name: 'Button', symbolId: webButton, location: loc(0), space: 'value' },
    { id: h5Export, kind: 'local', name: 'Button', symbolId: h5Button, location: loc(1), space: 'value' },
    { id: star, kind: 'star', requestId: forward, location: loc(2), space: 'value' },
  ],
  links: [
    createLink(linkId(0), barrel, webButton, { exportId: star, next: linkId(2) }, web),
    createLink(linkId(1), barrel, h5Button, { exportId: star, next: linkId(3) }, h5),
    createLink(linkId(2), webFile, webButton, { exportId: webExport }, web),
    createLink(linkId(3), h5File, h5Button, { exportId: h5Export }, h5),
  ],
  resolutions: [
    { via, targets: [web], status: 'linked', linkId: linkId(0) },
    { via, targets: [h5], status: 'linked', linkId: linkId(1) },
  ],
  references: [
    createReference(0, loc(5), 'jsx'), createReference(1, loc(5), 'jsx'),
    createReference(2, loc(6), 'read'),
  ],
  edges: [createEdge(0, webButton, web), createEdge(1, h5Button, h5)],
  facts: [
    {
      id: page, kind: 'web.page', version: 1, instanceId: 'routes', location: loc(4),
      symbolId: orderPage, data: { name: '订单管理' },
    },
    {
      id: 1 as FactId, kind: 'web.mount', version: 1, instanceId: 'routes', location: loc(8),
      targets: [web], symbolId: orderPage, data: { pageId: page, path: '/erp/order' },
    },
    {
      id: 2 as FactId, kind: 'web.mount', version: 1, instanceId: 'routes', location: loc(8),
      targets: [h5], symbolId: orderPage, data: { pageId: page, path: '/m/erp/order' },
    },
    {
      id: 3 as FactId, kind: 'web.route-file', version: 1, instanceId: 'routes',
      fileId: routes, data: { app: 'erp' },
    },
  ],
  diagnostics: [],
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

// 直接按样例中的键核对关系。仅本例采用连续 ID 与数组下标相同的布局。
function checkTarget(data: Snapshot, target: string, source: SymbolId, path: string) {
  const bindings = data.resolutions.filter(item => item.via === via && item.targets?.includes(target))
  check(bindings.length === 1, '同一目标应有唯一绑定')
  const [binding] = bindings
  check(binding?.status === 'linked', '缺少导入绑定')
  const entry = data.links[binding.linkId]
  check(entry?.status === 'resolved' && entry.fileId === barrel && entry.source === source, '包出口串到了其他端')
  check(entry.targets?.includes(target), '目标与包出口条件不匹配')
  const step = entry.steps[0]
  check(step.exportId === star && step.next !== undefined, '丢失星号转发')
  const local = data.links[step.next]
  check(local?.status === 'resolved' && local.source === source, '转发链与最终声明不一致')
  check(local.targets?.includes(target), '最终声明跨端')
  const request = data.requestTargets.find(item => item.requestId === forward && item.targets?.includes(target))
  check(request?.status === 'resolved' && request.fileId === local.fileId, '转发请求连接到错误文件')
  check(local.fileId === (target === web ? webFile : h5File), '同名出口在不同目标之间混淆')
  const declaration = data.exports[local.steps[0].exportId]
  check(declaration?.kind === 'local' && declaration.symbolId === source, '声明不一致')
  const edges = data.edges.filter(edge => edge.from === source)
  check(edges.length === 1 && edges[0]?.to === orderPage, '影响边错误或误连 AuditPage')
  const rule = edges[0].rules[0]
  check(rule.targets?.length === 1 && rule.targets[0] === target, '传播条件丢失')
  const uses = rule.evidence.map(id => {
    const ref = data.references.find(item => item.id === id)
    check(ref && ref.via === via, '引用没有指向当前导入')
    const location = data.locations[ref.location]
    check(location, '引用缺少位置')
    return [data.files[location.fileId]?.path, data.symbols[ref.owner]?.name, ref.usage, location.startLine]
  })
  check(new Set(rule.evidence).size === uses.length, '重复使用同一个引用')
  assert.deepEqual(uses.sort(), [
    ['apps/erp/orders.tsx', 'OrderPage', 'jsx', 4],
    ['apps/erp/orders.tsx', 'OrderPage', 'jsx', 4],
    ['apps/erp/orders.tsx', 'OrderPage', 'read', 5],
  ], '订单页应有两次渲染和一次普通读取')
  const mounts = data.facts.filter(fact => fact.kind === 'web.mount' && fact.targets?.includes(target))
  check(mounts.length === 1 && mounts[0]?.data.path === path, '挂载跨端混淆')
  check(mounts[0].data.pageId === page && data.facts[page]?.symbolId === orderPage, '页面关联错误')
  const mount = mounts[0]
  check(mount.symbolId === orderPage && mount.location !== undefined, '挂载应描述页面组件')
  const site = data.locations[mount.location]
  check(site?.fileId === routes && site.startLine === 10, '挂载证据应在路由文件第十行')
}

// 仅反序列化上面已经通过类型检查的常量。正式读端还要校验不受信任的输入。
const reopened: Snapshot = JSON.parse(JSON.stringify(example))
const fileFacts = reopened.facts.filter(fact => fact.fileId === routes)
check(fileFacts.length === 1 && fileFacts[0]?.kind === 'web.route-file', '证据文件被误当作事实主体')
const imported = reopened.imports[via]
check(imported?.imported === 'Button' && imported.local === 'B', '导入名或本地别名丢失')
check(reopened.requests[imported.requestId]?.specifier === '@company/ui', '跨包请求丢失')
const root = reopened.requestTargets.find(item => item.requestId === imported.requestId)
check(root?.status === 'resolved' && root.fileId === barrel, 'workspace 入口错误')
const uses = reopened.references.filter(item => item.via === via)
check(uses.length === 3 && uses.every(item => item.owner === orderPage), '直接使用者错误')
const renders = uses.filter(item => item.usage === 'jsx')
check(renders.length === 2 && new Set(renders.map(item => item.id)).size === 2, '使用点被合并')
check(renders.every(item => item.location === loc(5)), '同行位置丢失')
checkTarget(reopened, web, webButton, '/erp/order')
checkTarget(reopened, h5, h5Button, '/m/erp/order')

// 保持各表的行数和可见名称不变，破坏证据对应关系。
const verifyWeb = (data: Snapshot) => checkTarget(data, web, webButton, '/erp/order')
const crossed = reopened.resolutions.map(row => ({ ...row, targets: [web] as const }))
assert.throws(() => verifyWeb({ ...reopened, resolutions: crossed }), /唯一绑定/)
const wrongOwner = reopened.references.map(ref =>
  ref.id === refId(1) ? { ...ref, owner: auditPage } : ref)
assert.throws(() => verifyWeb({ ...reopened, references: wrongOwner }), /订单页应有两次渲染/)
const swapped = reopened.facts.map(row =>
  row.kind === 'web.mount' ? { ...row, targets: [row.targets?.[0] === web ? h5 : web] as const } : row)
assert.throws(() => verifyWeb({ ...reopened, facts: swapped }), /挂载跨端混淆/)
