import { analyzeFile } from './analyze.ts'
export { readDocumentation } from './analyze.ts'
import { link } from './link.ts'
import type { LanguageAdapter } from './contract.ts'

export type {
  LanguageAdapter,
  LocalSummary,
  LinkedModule,
  LinkInput,
  Tag,
  Attribute,
} from './contract.ts'

/** JS 与 TS 共享运行时绑定规则。声明文件只描述类型，不能作为运行时入口参与构图。 */
export const javascript: LanguageAdapter = {
  accepts(file) {
    return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file)
  },
  analyzeFile,
  link,
}
