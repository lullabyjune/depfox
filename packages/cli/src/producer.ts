import { writeFileSync } from 'node:fs'
import { build } from '@depfox/engine'
import { gitRevision, gitProvider, type GitInput } from '@depfox/provider-git'
import { javascript } from '@depfox/language-javascript'
import { history } from './history.ts'
import type { GraphReader } from '@depfox/core'
import { provide } from './index.ts'

/** Git 负责计算差异，语言适配器补充旧侧归属。输出中保留无法恢复的历史关系。 */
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

/** 仅在显式构图时加载。分开测量引擎和快照序列化、写盘的成本。 */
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
