import { analyzeFile } from './analyze.ts'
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

export const javascript: LanguageAdapter = {
  accepts(file) {
    return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file)
  },
  analyzeFile,
  link,
}
