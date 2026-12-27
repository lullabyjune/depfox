import type { LinkContext, SymbolId, Plugin, ReferenceId } from '@depfox/core'
import type { Tag } from '@depfox/language-javascript'
import { registration, type Mount } from './registration.ts'

// 到 link 阶段，跨文件转发和局部别名已有确定目标。通过引用位置关联声明，
// 可以区分同名组件，也能保留同一组件在不同路由中的各次注册。
function linkMounts(mounts: Mount[], { reference, report, addFact }: LinkContext) {
  const pages = new Set<SymbolId>()
  for (const { at, path, candidates } of mounts) {
    let known = false
    for (const { offset, initializers } of candidates) {
      const ref = reference(at.file, offset)
      if (!ref || ref.source === null) continue
      const symbol = ref.source
      const related: ReferenceId[] = []
      // 只标记确实参与别名初始化的读取。业务代码对同一组件的其他读取仍然有效。
      for (const start of initializers) {
        const read = reference(at.file, start)
        if (read?.source === symbol && read.usage === 'read') related.push(read.id)
      }
      const evidence = related.length ? { evidence: ref.id, related } : { evidence: ref.id }
      const component = ref.local
      // URL 未知时也要保留注册边界，避免影响沿注册语句扩散到路由容器的其他页面。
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
      // 页面按声明去重。挂载按位置保留，不能按 URL 或声明合并。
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
/** 分析时收集语法候选，链接时提交事实。注册表按任务隔离候选，插件不持有 AST。 */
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
