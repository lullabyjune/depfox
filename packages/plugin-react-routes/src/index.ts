import type { LinkContext, SymbolId, Plugin, ReferenceId } from '@depfox/core'
import type { Tag } from '@depfox/language-javascript'
import { registration, type Mount } from './registration.ts'

function linkMounts(mounts: Mount[], { reference, report, addFact }: LinkContext) {
  const pages = new Set<SymbolId>()
  for (const { at, path, candidates } of mounts) {
    let known = false
    for (const { offset, initializers } of candidates) {
      const ref = reference(at.file, offset)
      if (!ref || ref.source === null) continue
      const symbol = ref.source
      const related: ReferenceId[] = []
      for (const start of initializers) {
        const read = reference(at.file, start)
        if (read?.source === symbol && read.usage === 'read') related.push(read.id)
      }
      const evidence = related.length ? { evidence: ref.id, related } : { evidence: ref.id }
      const component = ref.local
      // Registration is still a propagation boundary when the URL cannot be recovered.
      if (!path?.startsWith('/')) {
        addFact({
          ...at,
          symbol,
          kind: 'web.registration',
          contract: 'web.registration@1',
          ...evidence,
          data: { component },
        })
        continue
      }
      if (!pages.has(symbol)) {
        addFact({
          ...at,
          symbol,
          kind: 'web.page',
          contract: 'web.page@1',
          data: { name: component },
        })
        pages.add(symbol)
      }
      addFact({
        ...at,
        symbol,
        kind: 'web.mount',
        contract: 'web.mount@1',
        ...evidence,
        data: { path, component },
      })
      known = true
    }
    if (!known)
      report({
        ...at,
        code: 'unknown-route',
        message: 'Expected a flat static Route with a linked component',
      })
  }
}
export function reactRoutes(): Plugin<Tag> {
  return {
    id: 'react-routes@1',
    source: '@depfox/plugin-react-routes',
    setup(on) {
      const mounts: Mount[] = []
      on.analyze((tag) => {
        const mount = registration(tag)
        if (mount) mounts.push(mount)
      })
      on.link((api) => linkMounts(mounts, api))
    },
  }
}
