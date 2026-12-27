// 构图、扩展和 Git 只从 @nightyang/depfox/build 暴露，保持根入口适用于离线查询。
export {
  build,
  buildWith,
  reactRoutes,
  type BuildPlugin,
  type PluginSelection,
  type Revision,
} from '@depfox/engine'
export {
  javascript,
  type Tag,
  type LanguageAdapter,
  type LocalSummary,
  type LinkedModule,
} from '@depfox/language-javascript'
export { gitRevision, gitProvider, type GitInput, type Locator } from '@depfox/provider-git'
export { history } from './history.ts'
export { changesSince } from './producer.ts'
