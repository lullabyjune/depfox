import type { ReadSnapshot, ReadExportEntry, ReadLink, ReadBinding } from './model.ts'

export function slot(file: string, name: string) {
  return JSON.stringify([file, name])
}
export function check(valid: unknown, what: string): asserts valid {
  if (!valid) throw new Error('Invalid snapshot: ' + what)
}

// Both validation and reverse lookups must distinguish an imported alias
// re-exported locally from a declaration defined here.
export function exportTargets(s: ReadSnapshot) {
  const values = new Map<string, ReadBinding>()
  for (const binding of s.imports) {
    if (binding.space === 'value') values.set(slot(binding.file, binding.local), binding)
  }
  return (entry: ReadExportEntry, name: string): string | undefined => {
    const via = entry.local === undefined ? entry : values.get(slot(entry.file, entry.local))
    if (!via) return
    const target = s.requests[via.request]!.target
    if (target) return slot(target, entry.star ? name : via.imported)
  }
}

function validateEntries(s: ReadSnapshot, files: Map<string, number>) {
  for (const request of s.requests) {
    const at = request.specifierRange
    if (at)
      check(
        request.line <= at.line && at.line <= at.end && at.end <= request.end,
        'specifier range',
      )
    if (request.status === 'resolved') {
      check(files.has(request.target) && !request.reason, 'request target')
      if (request.packageRoot !== undefined) {
        check(
          request.entryField &&
            (request.packageRoot === '.' || request.target.startsWith(request.packageRoot + '/')),
          'package entry',
        )
      }
    }
    if (request.entryField !== undefined)
      check(request.packageRoot !== undefined, 'package identity')
  }
  for (const entry of s.exports) {
    if (entry.form === 'capture')
      check(entry.name === 'default' && entry.space === 'value', 'capture form')
    if (entry.request === undefined) continue
    const request = s.requests[entry.request]
    check(request?.file === entry.file && request.kind === 'reexport', 'export request')
  }
  const links = new Map<string, ReadLink>()
  for (const link of s.links) {
    const key = slot(link.file, link.name)
    check(files.has(link.file) && !links.has(key), 'link identity')
    check(new Set(link.steps).size === link.steps.length, 'duplicate link step')
    if (link.source !== null) {
      const symbol = s.symbols[link.source]
      check(symbol && symbol.space !== 'type' && link.steps.length, 'link source')
    }
    links.set(key, link)
  }
  return links
}

function checkBindings(s: ReadSnapshot, links: Map<string, ReadLink>) {
  for (const b of s.imports) {
    const request = s.requests[b.request]
    check(request?.file === b.file && request.kind === 'import', 'binding request')
    if (b.space === 'type') {
      check(b.source === null, 'type-only binding has a value')
      continue
    }
    if (b.namespace) check(b.imported === '*', 'namespace binding')
    if (!request.target || b.namespace) {
      check(b.source === null, 'unresolved import source')
      continue
    }
    const link = links.get(slot(request.target, b.imported))
    check(link && link.source === b.source, 'import source')
  }
}

// A closed cycle that claims an unrelated symbol is not sufficient proof.
// Propagate a single bit from grounded local declarations, never entire paths.
function checkProvenance(s: ReadSnapshot, links: Map<string, ReadLink>) {
  const next = exportTargets(s)
  const dependents = new Map<ReadLink, ReadLink[]>()
  const grounded = new Set<ReadLink>()
  for (const link of s.links) {
    for (const id of link.steps) {
      const entry = s.exports[id]
      check(entry?.file === link.file, 'link step file')
      check(entry.star ? link.name !== 'default' : entry.name === link.name, 'link step name')
      if (link.source === null) continue
      check(entry.space === 'value', 'type-only link step')
      const key = next(entry, link.name)
      if (key !== undefined) {
        const target = links.get(key)
        check(target && target.source === link.source, 'link step source')
        const binding = entry.form === 'capture' ? id : target.capture
        check(link.capture === binding, 'forwarded binding identity')
        const prior = dependents.get(target)
        if (prior) {
          prior.push(link)
          continue
        }
        dependents.set(target, [link])
        continue
      }
      const symbol = s.symbols[link.source]!
      check(symbol.file === link.file && symbol.name === entry.local, 'link step declaration')
      check(link.capture === (entry.form === 'capture' ? id : undefined), 'local binding identity')
      grounded.add(link)
    }
  }
  for (const link of grounded) {
    for (const dependent of dependents.get(link) ?? []) grounded.add(dependent)
  }
  for (const link of s.links) {
    if (link.source !== null) check(grounded.has(link), 'link step cycle without a declaration')
  }
}

export function checkLinks(s: ReadSnapshot, files: Map<string, number>) {
  const links = validateEntries(s, files)
  checkBindings(s, links)
  checkProvenance(s, links)
}
