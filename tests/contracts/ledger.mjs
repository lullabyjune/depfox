import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { exact } from '../corpus/plan.mjs'
import { caseIds } from '../../scripts/coverage.mjs'
import { obligations } from './requirements.mjs'

export function expandCases(token, universe) {
  if (token.endsWith('-*')) return universe.filter((id) => id.startsWith(token.slice(0, -1)))
  const range = /^([A-Z]+)(\d+)\.\.\1(\d+)$/.exec(token)
  if (!range) return [token]
  const [, prefix, first, last] = range
  return Array.from(
    { length: Number(last) - Number(first) + 1 },
    (_, i) => prefix + String(Number(first) + i).padStart(first.length, '0'),
  )
}

export function planCases(universe, complete = false) {
  const cases = new Map(universe.map((id) => [id, {}]))
  const groups = {}
  for (const [capability, rules] of Object.entries(obligations)) {
    const ids = new Set()
    for (const [key, selectors] of Object.entries(rules)) {
      for (const selector of selectors.split(' ')) {
        const [token, count] = selector.split('@')
        const matches = expandCases(token, universe)
        if (complete)
          assert(
            matches.length && matches.every((id) => cases.has(id)),
            'Invalid requirement ' + selector,
          )
        if (count) assert(/^[1-9][0-9]*$/.test(count), selector)
        for (const id of matches) {
          if (!cases.has(id)) continue
          const row = cases.get(id)
          assert(!Object.hasOwn(row, key), 'Repeated observation ' + id + ' ' + key)
          row[key] = Number(count ?? 1)
          ids.add(id)
        }
      }
    }
    groups[capability] = [...ids]
  }
  for (const [id, needed] of cases) assert(Object.keys(needed).length, 'Unreviewed test ' + id)
  return { cases, groups }
}

export function verifyCases(planned, rows) {
  exact(
    [...planned.keys()],
    rows.map((r) => r.id),
    'case evidence',
  )
  for (const { id, counts } of rows) {
    const required = planned.get(id)
    exact(Object.keys(required), Object.keys(counts), id + ' measurements')
    for (const [key, minimum] of Object.entries(required))
      assert(Number.isInteger(counts[key]) && counts[key] >= minimum, id + ' missing ' + key)
  }
}

export function readCases(dir, suite, names) {
  const ids = caseIds(suite, names)
  const index = new Map(names.map((name, i) => [name, ids[i]]))
  const rows = readdirSync(dir).flatMap((file) => {
    const text = readFileSync(join(dir, file), 'utf8')
    return text
      .trim()
      .split('\n')
      .map((line) => {
        const { name, counts } = JSON.parse(line)
        assert(index.has(name), 'Unexpected observation ' + name)
        return { id: index.get(name), counts }
      })
  })
  verifyCases(planCases(ids).cases, rows)
  return rows.sort((a, b) => a.id.localeCompare(b.id))
}
