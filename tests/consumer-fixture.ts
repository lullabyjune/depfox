import { open, finalize } from '@depfox/core'

const meta = {
  schemaVersion: 5,
  source: { kind: 'workspace', head: 'head', prefix: '.', contentId: 'fixture' },
  analysis: { analyzer: 'fixture', language: 'test', plugins: [] },
  snapshotId: 'pending',
  revision: null,
  target: 'default',
  roots: ['.'],
  excluded: [],
  plugins: ['company@1'],
}
export function consumerGraph(contract = 'web.mount@1', path: unknown = '/demo') {
  const at = { file: 'page.tsx', line: 1, end: 1 }
  return open(
    finalize({
      packages: [],
      meta,
      files: [{ file: at.file, lines: 3, packageRoot: null, hash: 'file' }],
      symbols: [
        { ...at, id: 0, name: 'a', kind: 'variable' },
        { ...at, id: 1, name: 'b', kind: 'variable' },
        { ...at, id: 2, line: 2, end: 2, name: 'Page', kind: 'function' },
        { ...at, id: 3, line: 3, end: 3, name: 'App', kind: 'variable' },
      ],
      references: [
        { ...at, id: 0, owner: 1, source: 0, local: 'a', via: null, usage: 'member' },
        { ...at, id: 1, owner: 2, source: 1, local: 'b', via: null, usage: 'jsx', line: 2, end: 2 },
        {
          ...at,
          id: 2,
          owner: 3,
          source: 2,
          local: 'Page',
          via: null,
          usage: 'jsx',
          line: 3,
          end: 3,
        },
      ],
      edges: [
        { from: 0, to: 1, rules: [{ evidence: 0, precision: 'widened', target: 'default' }] },
        { from: 1, to: 2, rules: [{ evidence: 1, precision: 'declaration', target: 'default' }] },
        { from: 2, to: 3, rules: [{ evidence: 2, precision: 'declaration', target: 'default' }] },
      ],
      facts: [
        {
          ...at,
          line: 3,
          end: 3,
          kind: 'web.mount',
          contract,
          producer: 'company@1',
          symbol: 2,
          evidence: 2,
          data: { path },
        },
      ],
      requests: [],
      imports: [],
      exports: [],
      anchors: [],
      links: [],
      diagnostics: [],
    }),
  )
}
