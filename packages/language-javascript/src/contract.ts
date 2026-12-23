import type { LanguageAdapter as Adapter, Location } from '@depfox/core'

export type { LinkedModule, LinkInput, LocalSummary } from '@depfox/core'

export type Attribute = {
  literal?: string
  identifier?: number
  jsx?: number
  // Offsets are local to this file. Branches describe possible values without
  // claiming that the condition or either side is known at build time.
  initializers?: readonly number[]
  alternatives?: readonly Attribute[]
}
export type Tag = Location & {
  name: string
  imported: string | undefined
  origin: 'local' | 'import' | 'unbound'
  specifier: string | undefined
  attributes: ReadonlyMap<string, Attribute>
  // A later spread may have replaced these attributes, including their associated references.
  uncertain: ReadonlySet<string>
  nested: boolean
}

export type LanguageAdapter = Adapter<Tag>
