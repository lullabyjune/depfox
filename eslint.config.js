import js from '@eslint/js'
import ts from 'typescript-eslint'

const lines = (max) => ['error', { max, skipBlankLines: true, skipComments: true }]
export default ts.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'samples/**', '.realworld/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...ts.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
    rules: {
      'no-restricted-syntax': ['error', 'IfStatement[alternate]'],
      'no-nested-ternary': 'error',
      'max-lines': lines(300),
      'max-lines-per-function': lines(60),
    },
  },
)
