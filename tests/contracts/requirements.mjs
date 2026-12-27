// Reviewed separately from scenario code and from capability membership.
// A case can owe several independent observations. The number after @ is
// the required number of checks for distinct branches within a single case.
export const obligations = {
  'diagnostics.complete': {
    'diagnostic.sites': 'IT21 IT35 IT44',
  },
  'language.binding': {
    'binding.owners': 'UT19 UT35',
    'binding.entries': 'UT33',
    'binding.alias': 'UT39',
    'binding.unknown': 'UT40',
    'binding.exportUse': 'M-*@2 L18..L20',
  },
  'esm.forward': {
    'link.reverse': 'UT16',
    'link.unused': 'UT42',
    'link.diamond': 'IT27',
    'link.forwards': 'IT30',
    'link.publicPages': 'P01..P03 P07..P09 P11 P12 P14 P30',
    'link.unusedSlot': 'P04',
    'link.twoArms': 'P10',
    'link.editedSource': 'P17..P21@2',
    'esm.result': 'I-* S-* S01..S30 N01..N10 T01..T04',
    'esm.identity': 'I-* S-* S01..S30 N01..N10 T01..T04',
  },
  'esm.broken': {
    'esm.result': 'U-*',
    'esm.identity': 'U-*',
    'link.brokenBranch': 'IT21 P05@3 P06@2 P07 P11',
  },
  'language.spaces': {
    'space.noRuntime': 'UT22 UT29 UT37 P13 P22 Q07 IT20',
    'space.runtime': 'UT31 UT36 IT19 IT24 L17 P23 P24',
    'space.pages': 'TS-*',
    'space.diagnostics': 'TS-*',
    'space.requests': 'IT26',
  },
  'language.unknown': {
    'unknown.locations': 'UT34 UT41 L24..L42 NS-* P25..P29 IT34',
  },
  'selection.write': {
    'write.capture': 'UT30@4 L21..L23 P15 P16',
    'write.range': 'UT32',
    'write.propagation': 'IT18 Q01@3 L01..L16 W-*@4',
  },
  'selection.ranges': {
    'range.inclusive': 'UT01 UT15',
    'range.export': 'IT07 IT43',
    'range.changed': 'D-* Q03 P17..P21',
    'range.changedPath': 'D-*',
    'range.invalid': 'Q11',
    'range.duplicates': 'UT48',
  },
  'resolve.workspace': {
    'resolve.paths': 'UT20@2',
    'resolve.index': 'IT23 IT26',
    'resolve.package': 'IT33 IT34 IT35 IT40 IT41 IT44 Q08 Q09',
    'resolve.request': 'F01..F27',
    'resolve.uses': 'F01..F24',
    'resolve.reads': 'F25..F27',
  },
  'scope.mixed': {
    'scope.states': 'UT08 IT08 IT09 Q14@2',
  },
  'routes.mount': {
    'mount.registration': 'UT38 UT43..UT46',
    'mount.pages': 'IT06 IT10 IT11 V01..V07 Q04..Q06',
    'mount.alias': 'IT12',
  },
  'components.direct': {
    'components.target': 'IT25 IT30 IT43 UT03',
    'components.scope': 'UT50@3',
  },
  'refs.origins': {
    'refs.occurrences': 'UT09 IT25 IT30',
  },
  'impact.attribution': {
    'impact.pages': 'UT05 IT08 IT28 B01 Q14',
    'impact.inputs': 'B01@2 Q14@4',
  },
  'impact.evidence': {
    'impact.explanation': 'IT28 IT29@25 IT31',
  },
  'impact.precision': {
    'impact.widened': 'UT05 IT22',
    'impact.dynamic': 'UT51 UT53 UT54 IT45@3',
    'impact.sites': 'B02@6',
  },
  'core.occurrences': {
    'reader.rules': 'UT17 IT25',
    'reader.endpoints': 'UT14',
  },
  'core.codec': {
    'codec.isolation': 'UT10 IT32',
    'codec.rejection': 'UT11@21 UT12@8 UT13 UT52@9 IT01..IT04@2 K01..K05@2',
    'codec.positive': 'IT05',
  },
  'engine.adapter': {
    'adapter.extraction': 'UT19 UT35 UT41',
    'adapter.once': 'UT23@3',
    'adapter.invalid': 'Q12',
  },
  'engine.lifecycle': {
    'lifecycle.release': 'UT18 UT24 UT27 IT17',
    'lifecycle.delivery': 'UT21 UT23@3',
    'lifecycle.phases': 'UT25',
    'lifecycle.access': 'UT26',
    'lifecycle.lazy': 'UT28',
  },
  'extension.fact': {
    'fact.mount': 'UT03 IT16',
    'fact.invalid': 'UT04 UT07 UT49',
    'fact.provenance': 'UT14 UT25',
    'fact.edge': 'Q10',
  },
  'offline.consumer': {
    'offline.access': 'UT09',
    'offline.boundary': 'UT09 IT15',
    'offline.replay': 'IT25 IT30@4',
    'offline.showcase': 'IT43',
  },
  'git.history': {
    'git.hunks': 'UT02 UT47',
    'git.mergeBase': 'Q13 IT33 IT46@3',
    'git.deletion': 'IT36 IT37 Q02 H01',
    'git.revision': 'IT38',
    'git.rename': 'IT39',
  },
  'provider.replay': {
    'replay.mismatch': 'UT06 IT33',
    'replay.providers': 'IT42',
  },
  'engineering.style': {
    'lint.branches': 'IT13@4',
    'lint.lines': 'IT14@2',
  },
  'external.holdout': {
    'holdout.pages': 'RW01 RW02',
    'holdout.gaps': 'RW01 RW02',
  },
}
