// Generate application source only. Neither expected pages nor measured counts
// come from this module. A contract can fall back to a predecessor or its peer.
const pad = (n) => String(n).padStart(3, '0')
const name = (i) => 'review' + pad(i)
const plans = Array.from({ length: 128 }, (_, i) => i)
export const domains = [
  'sales',
  'rebates',
  'freight',
  'insurance',
  'duties',
  'settlement',
  'credit',
  'returns',
]
export const channels = ['direct', 'partner', 'wholesale', 'overseas']
const fields = [
  'Invoice',
  'Credit',
  'Adjustment',
  'Release',
  'Reserve',
  'Balance',
  'WriteOff',
  'Refund',
]
const capital = (s) => s[0].toUpperCase() + s.slice(1)

function field(j, offset) {
  const n = (j + offset) % 4
  const key = fields[(j + offset) % fields.length] + Math.floor(j / fields.length)
  const basis = ['gross', 'unpaid', 'residual', 'exposure'][n]
  const gate = ['openPeriod', 'signed', 'allocated'][(j + offset) % 3]
  const deduction = ['withheld', 'disputed', 'settled', 'hold'][n]
  const mask = 1 + ((offset * 73 + j * 13) % 255)
  const prior =
    j === 0
      ? 'hold'
      : 'basis' + fields[(j + offset - 1) % fields.length] + Math.floor((j - 1) / fields.length)
  return {
    key,
    body: `function basis${key}(doc) {
  return bounded(${basis}(doc), minimum(doc), limit(doc))
}
function permit${key}(doc) {
  return ${gate}(doc) && regionAllowed(doc, ${mask}) && valid(basis${key}(doc))
}
function release${key}(doc) {
  if (!permit${key}(doc)) return hold(doc)
  return accepted(basis${key}(doc), Math.min(${prior}(doc), ${deduction}(doc)))
}
function post${key}(doc) {
  return journal(release${key}(doc), permit${key}(doc), '${key}')
}`,
  }
}

function moduleSource(domain, channel, i, size) {
  const imports = [
    "import { bounded, gross, unpaid, residual, exposure, minimum, limit, openPeriod, signed, allocated, regionAllowed, valid, accepted, disputed, withheld, settled, hold, journal } from '@ops/workflow'",
  ]
  const branches = []
  function fallback(k, when, specifier) {
    imports.push(`import { ${name(k)} } from '${specifier}'`)
    branches.push(`  if (${when}) return ${name(k)}(doc, depth - 1)`)
  }
  if (i % 16 === 0) fallback(i + 15, 'doc.disputed > 0', '@ops/' + domains[domain ^ 1])
  if (i > 0) fallback(i - 1, 'doc.year < ' + (2010 + (i % 16)), './' + name(i - 1))
  if (i > 1) fallback(i - 2, 'doc.locked', './' + name(i - 2))
  const offset = domain * 512 + channel * 128 + i
  const items = Array.from({ length: size }, (_, j) => field(j, offset))
  return `${imports.join('\n')}

${items.map((f) => f.body).join('\n\n')}

const actions = [${items.map((f) => 'post' + f.key).join(', ')}]
export function ${name(i)}(doc, depth) {
  if (depth <= 0) return hold(doc)
${branches.join('\n')}
  const post = actions[doc.stage % actions.length]
  return post(doc).amount
}
`
}

function book(domain, channel) {
  const imports = plans.map((i) => `import { ${name(i)} } from './${name(i)}'`)
  const actions = plans.map(
    (i) => `export function submit${pad(i)}(amount, year, region) {
  const paid = Math.floor(amount / ${2 + (i % 7)})
  const reserved = Math.floor(amount / ${3 + (i % 10)})
  const doc = {
    amount, year, region, paid, reserved,
    disputed: year < 2016 ? amount - paid : 0,
    minimum: ${i + domain}, limit: ${20000 + channel * 5000 + i * 1000},
    locked: year < ${2012 + (i % 9)}, signatures: region % 3,
    stage: (region + year + ${i}) % 120
  }
  return ${name(i)}(doc, 128)
}`,
  )
  const cases = plans.map((i) => `    case ${i}: return submit${pad(i)}(amount, year, region)`)
  return `${imports.join('\n')}

${actions.join('\n\n')}

export function submit(contract, amount, year, region) {
  switch (contract) {
${cases.join('\n')}
    default: throw new RangeError('Unknown contract')
  }
}
`
}

function entry(domain, active) {
  const imports = active.map((c) => `import { submit as ${c} } from './${c}/book'`)
  const exports = plans.map((i) => `export { ${name(i)} } from './direct/${name(i)}'`)
  return `${imports.join('\n')}
${exports.join('\n')}

const submitters = [${active.join(', ')}]
export function quote${capital(domain)}(contract, amount, year, region) {
  const submit = submitters[region % submitters.length]
  return submit(contract, amount, year, region)
}
`
}

export function* sources(profile) {
  const active =
    profile === 'capacity' || profile.startsWith('wide') ? channels : channels.slice(0, 1)
  const width = { capacity: 120, high: 84, wide: 22, wide23: 23, wide24: 24, pilot: 12, daily: 4 }[
    profile
  ]
  for (const [d, domain] of domains.entries()) {
    const base = 'packages/' + domain + '/'
    yield [
      base + 'package.json',
      JSON.stringify({ name: '@ops/' + domain, private: true, source: 'index.js' }) + '\n',
    ]
    yield [base + 'index.js', entry(domain, active)]
    for (const [c, channel] of active.entries()) {
      const dir = base + channel + '/'
      yield [dir + 'book.js', book(d, c)]
      for (const i of plans) yield [dir + name(i) + '.js', moduleSource(d, c, i, width)]
    }
  }
}
