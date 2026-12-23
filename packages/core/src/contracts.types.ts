// Imported by the workspace compiler, never by the runtime. Keep these
// negative cases next to the real API rather than the design experiments.
import type {
  Binding,
  ExportEntry,
  ExportLink,
  Fact,
  GraphReader,
  ImportId,
  Location,
  ModuleRequest,
  Reference,
  ReferenceId,
  RequestId,
  Snapshot,
  SnapshotDraft,
  SymbolId,
} from './index.ts'

function checkReader(g: GraphReader, id: SymbolId, binding: ImportId, ref: ReferenceId) {
  const source = g.symbol(id)
  const handle = g.handle(id)
  g.resolveHandle(handle)
  g.reference(ref)
  // @ts-expect-error An import is not a symbol
  g.outbound(binding)
  // @ts-expect-error A reference is not a request
  g.request(ref)
  // @ts-expect-error A reference is not a forwarding step
  g.exportEntry(ref)
  // @ts-expect-error Public handles include the snapshot identity
  g.resolveHandle({ symbolId: id })
  // @ts-expect-error Consumer access is read-only
  source.name = 'edited'
  // @ts-expect-error Evidence cannot be removed from an indexed edge
  g.outbound(id)[0]!.rules.length = 0
  // @ts-expect-error Impact traversal belongs to the consumer
  void g.impact
  // @ts-expect-error Declaration selection belongs to the consumer
  void g.findReferences
}

function checkRecords(
  at: Location,
  symbol: SymbolId,
  id: ReferenceId,
  via: ImportId,
  request: RequestId,
) {
  const binding: Binding = {
    ...at,
    id: via,
    local: 'B',
    imported: 'Button',
    request,
    space: 'value',
    source: symbol,
  }
  const use = { ...at, id, owner: symbol, local: 'B', usage: 'jsx' } as const
  const local: Reference = { ...use, via: null, source: symbol }
  const pending: Reference = { ...use, via, source: null }
  // @ts-expect-error Import bindings require the right identity table
  binding.request = id
  // @ts-expect-error A local use cannot be left unbound
  const unbound: Reference = { ...use, via: null, source: null }
  // @ts-expect-error Resolved requests need the selected file
  const missing: ModuleRequest = {
    ...at,
    specifier: './lib',
    kind: 'import',
    status: 'resolved',
    target: null,
  }
  // @ts-expect-error A linked export must have a source
  const unresolved: ExportLink = {
    file: at.file,
    name: 'B',
    steps: [],
    status: 'linked',
    source: null,
  }
  // @ts-expect-error Every export identifies a local or forwarded slot
  const noSlot: ExportEntry = { ...at, name: 'B', space: 'value' }
  // @ts-expect-error A forwarding step cannot point into the reference table
  const steps: ExportLink['steps'] = [id]
  // @ts-expect-error Facts carry JSON rather than callbacks
  const data: Fact['data'] = { run: () => symbol }
  return { local, pending, unbound, missing, unresolved, noSlot, steps, data }
}

function checkDraft(draft: SnapshotDraft) {
  // @ts-expect-error A writer must complete linking before publishing
  const wire: Snapshot = draft
  return wire
}

void checkReader
void checkRecords
void checkDraft
