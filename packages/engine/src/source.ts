import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SourceView, SourceEntry, SnapshotDraft } from '@depfox/core'
import { hash, type plan } from './project.ts'

/** 独立 SDK 也可以传入普通目录；Git 的项目发现与版本选择由上层负责。 */
export function directory(root: string): SourceView {
  return {
    identity: { kind: 'workspace', head: null, prefix: '.' },
    entries(dir) {
      return readdirSync(join(root, dir), { withFileTypes: true }).map((item): SourceEntry => {
        const name = item.name
        if (item.isDirectory()) return { name, kind: 'directory' }
        return { name, kind: item.isFile() ? 'file' : 'symlink' }
      })
    },
    read: (file) => readFileSync(join(root, file), 'utf8'),
  }
}

// 清单也能改变绑定。清单内容不写入图，只把路径和摘要纳入身份。
// packageRoot 来自参与解析的同一批清单，离线展示无需再次读取 package.json。
export function identify(
  graph: SnapshotDraft,
  view: SourceView,
  project: ReturnType<typeof plan>,
  attested: string | null,
) {
  view.verify?.()
  const files = graph.files.map((f) => [f.file, f.hash])
  const contentId = hash(JSON.stringify([project.inputs, files]))
  graph.packages = Array.from(project.packages, ([root, pkg]) => ({
    root,
    name: typeof pkg.name === 'string' && pkg.name ? pkg.name : null,
  })).sort((a, b) => Number(a.root > b.root) - Number(a.root < b.root))
  graph.meta.source = { ...view.identity, contentId }
  // 兼容 SDK 显式提供的逐文件提交证明。普通 Workspace View 从不自动借用 HEAD。
  if (attested) graph.meta.source = { ...graph.meta.source, kind: 'commit', head: attested }
  const source = graph.meta.source
  graph.meta.revision = source.kind === 'commit' ? source.head : null
}
