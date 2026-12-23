import { build, reactRoutes, type BuildPlugin } from 'depfox/build'
import type { Plugin, LanguageAdapter } from 'depfox'
export function create(root: string) {
  const phases: string[] = []
  const subscriber: BuildPlugin = {
    id: 'subscriber',
    setup(on) {
      on.plan(() => phases.push('plan'))
      on.analyze((event) => phases.push(event.name))
      on.link(() => phases.push('linked'))
      on.graphReady((graph) => phases.push(graph.meta.snapshotId))
      on.dispose(() => phases.push('released'))
    },
  }
  const { snapshot } = build(root, ['.'], null, [subscriber, reactRoutes()])
  if (
    !phases.includes('Route') ||
    phases.slice(-3).join() !== ['linked', snapshot.meta.snapshotId, 'released'].join()
  )
    throw new Error('Broken plugin lifecycle')
  return JSON.stringify(snapshot)
}
export type Extension<T> = { language: LanguageAdapter<T>; plugin: Plugin<T> }
