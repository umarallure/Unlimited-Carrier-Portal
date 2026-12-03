import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agencyCarrierIdsForAgencies, agencyNamesFromLinks } from './agencyFilter'

const LINKS = [
  { id: 'sh-ahl', agencyName: 'Safe Harbor Insurance' },
  { id: 'rl-ahl', agencyName: 'Red Light Insurance' },
  { id: 'rl-ethos', agencyName: 'Red Light Insurance' },
]

test('dropdown lists each agency once, sorted', () => {
  assert.deepEqual(agencyNamesFromLinks(LINKS), ['Red Light Insurance', 'Safe Harbor Insurance'])
})

test('selecting an agency returns only its carrier links', () => {
  assert.deepEqual(agencyCarrierIdsForAgencies(LINKS, ['Red Light Insurance']), ['rl-ahl', 'rl-ethos'])
  assert.deepEqual(agencyCarrierIdsForAgencies(LINKS, ['Safe Harbor Insurance']), ['sh-ahl'])
})

test('several agencies are combined', () => {
  assert.equal(agencyCarrierIdsForAgencies(LINKS, ['Red Light Insurance', 'Safe Harbor Insurance'])?.length, 3)
})

test('no selection means no agency restriction', () => {
  assert.equal(agencyCarrierIdsForAgencies(LINKS, []), undefined)
})

test('an agency with no links matches nothing instead of everything', () => {
  const ids = agencyCarrierIdsForAgencies(LINKS, ['Unknown'])
  assert.equal(ids?.length, 1)
  assert.ok(!LINKS.some((l) => l.id === ids![0]))
})
