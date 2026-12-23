import { writeFileSync } from 'node:fs'
import { build } from '@depfox/engine'
import { gitRevision, gitProvider, type GitInput } from '@depfox/provider-git'
import { javascript } from '@depfox/language-javascript'
import { history } from './history.ts'
import type { GraphReader } from '@depfox/core'
import { provide } from './index.ts'

export function changesSince(root: string, graph: GraphReader, base?: string, head?: string) {
  return provide<GitInput>(
    graph,
    [
      {
        id: 'git',
        source: '@depfox/provider-git',
        create: () => gitProvider(root, history(javascript)),
      },
    ],
    'git',
    { base, head },
  )
}

export function produce(root: string, out: string, roots: string[] | undefined) {
  const start = performance.now()
  const { snapshot, parseMs, linkMs } = build(root, roots, gitRevision(root))
  const built = performance.now()
  const graphPeakKiB = process.resourceUsage().maxRSS
  const json = JSON.stringify(snapshot)
  writeFileSync(out, json, { flag: 'wx' })
  const written = performance.now()
  return {
    out,
    meta: snapshot.meta,
    files: snapshot.files.length,
    symbols: snapshot.symbols.length,
    edges: snapshot.edges.length,
    references: snapshot.references.length,
    diagnostics: snapshot.diagnostics,
    metrics: {
      buildMs: built - start,
      parseMs,
      linkMs,
      graphPeakKiB,
      writeMs: written - built,
      writePeakKiB: process.resourceUsage().maxRSS,
      bytes: Buffer.byteLength(json),
    },
  }
}
