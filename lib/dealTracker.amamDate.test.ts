import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amamDealDate } from './dealTracker'

test('AMAM deal date uses App Date (the sale date) over RecvDate / PolicyDate', () => {
  // Real case: policy 0115965260, sold 12/09; RecvDate and PolicyDate are the first draft date.
  assert.equal(
    amamDealDate({ recvdate_raw: '01/04/2027', policydate_raw: '01/04/2027', app_date_raw: '12/09/2026' }),
    '12/09/2026',
  )
  // Real case: policy 0115946840, sold 12/08.
  assert.equal(
    amamDealDate({ recvdate_raw: '12/24/2026', policydate_raw: '12/24/2026', app_date_raw: '12/08/2026' }),
    '12/08/2026',
  )
})

test('AMAM deal date falls back to RecvDate, then PolicyDate, when App Date is missing', () => {
  assert.equal(amamDealDate({ recvdate_raw: '12/20/2026', policydate_raw: '01/01/2027', app_date_raw: '' }), '12/20/2026')
  assert.equal(amamDealDate({ recvdate_raw: null, policydate_raw: '01/01/2027', app_date_raw: null }), '01/01/2027')
})

test('AMAM deal date is null when there is no policy or no date', () => {
  assert.equal(amamDealDate(undefined), null)
  assert.equal(amamDealDate(null), null)
  assert.equal(amamDealDate({ recvdate_raw: '', policydate_raw: '', app_date_raw: '' }), null)
})
