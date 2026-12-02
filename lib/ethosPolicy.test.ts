import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectPolicyNumberColumn } from './fileParser'
import { buildEthosPolicyRows, resolveSourceFormat, resolveTargetTable } from './uploadLogic'
import { ethosMonthlyPremium } from './dealTracker.ethos'

const HEADERS = [
  'Name', 'Policy ID', 'Status', 'Product', 'Carrier', 'Premium', 'Premium Mode', 'Coverage', 'Created Date',
  'Submission Date', 'Effective Date', 'Agent Name', 'Agent NPN', 'Agent Email', 'Partner Role', 'Email', 'Age',
  'Product Name', 'Policy Term', 'Annual Target Premium', 'Mode', 'C360 Link', 'Phone', 'State', 'Qualifying Premium',
  'gender', 'Policy Effective Date', 'Paid to date',
]

const pending = {
  'Name': 'Jane D', 'Policy ID': 'TA0000000001', 'Status': 'SUBMITTED_FOR_FUTURE_ISSUANCE', 'Product': 'tawln',
  'Carrier': 'cuna mutual', 'Premium': '150.07000732421875', 'Premium Mode': 'MONTHLY', 'Coverage': '11000',
  'Created Date': '2026-11-30', 'Submission Date': '2026-11-30', 'Effective Date': '2026-12-09',
  'Agent Name': 'Test Agent', 'Agent NPN': '12345678', 'Agent Email': 'test.agent@example.com', 'Partner Role': 'writing',
  'Email': 'j***@example.com', 'Age': '76', 'Product Name': 'Trustage Advantage Whole Life', 'Policy Term': '',
  'Annual Target Premium': '', 'Mode': 'MONTHLY', 'C360 Link': 'https://example.com/p/1', 'Phone': '(862) ***-****',
  'State': 'NJ', 'Qualifying Premium': '150.07', 'gender': '', 'Policy Effective Date': '2026-12-09', 'Paid to date': '',
}
const approved = {
  ...pending, 'Name': 'Sam T', 'Policy ID': 'SI0000000002', 'Status': 'APPROVED', 'Product': 'tsterm', 'Premium': '37',
  'Coverage': '200000', 'Submission Date': '', 'Effective Date': '', 'Policy Effective Date': '', 'Qualifying Premium': '',
  'Product Name': 'Trustage Term Life',
}

test('"Policy ID" is detected as the policy number column', () => {
  assert.equal(detectPolicyNumberColumn(HEADERS), 'Policy ID')
})

test('Ethos Policy files resolve to ethos_policies / ETHOS_POLICY', () => {
  assert.equal(resolveTargetTable('ETHOS', 'Policy'), 'ethos_policies')
  assert.equal(resolveSourceFormat('ETHOS', 'Policy'), 'ETHOS_POLICY')
})

test('Ethos Commission files are not supported yet', () => {
  assert.throws(() => resolveTargetTable('ETHOS', 'Commission'))
  assert.equal(resolveSourceFormat('ETHOS', 'Commission'), null)
})

test('builder maps columns, rounds float noise and nulls blanks', () => {
  const rows = buildEthosPolicyRows(
    [
      { data: pending, policyNumber: 'TA0000000001' },
      { data: approved, policyNumber: 'SI0000000002' },
    ] as any,
    'ac-1', 'file-1', 'policies.csv',
  )
  assert.equal(rows.length, 2)
  const [a, b] = rows
  assert.equal(a.policy_number, 'TA0000000001')
  assert.equal(a.insured_name, 'Jane D')
  assert.equal(a.status, 'SUBMITTED_FOR_FUTURE_ISSUANCE')
  assert.equal(a.premium, 150.07)
  assert.equal(a.coverage, 11000)
  assert.equal(a.age, 76)
  assert.equal(a.effective_date, '2026-12-09')
  assert.equal(a.agent_npn, '12345678')
  assert.equal(a.underwriting_carrier, 'cuna mutual')
  assert.equal(a.policy_term, null)
  assert.equal(a.gender, null)
  assert.equal(a.paid_to_date, null)
  assert.equal(a.agency_carrier_id, 'ac-1')
  assert.equal(a.file_id, 'file-1')
  assert.equal(a.source_format, 'ETHOS_POLICY')
  assert.equal(b.status, 'APPROVED')
  assert.equal(b.premium, 37)
  assert.equal(b.submission_date, null)
  assert.equal(b.effective_date, null)
  assert.equal(b.qualifying_premium, null)
})

test('premium converts to a monthly figure by premium mode', () => {
  assert.equal(ethosMonthlyPremium(150.07, 'MONTHLY'), 150.07)
  assert.equal(ethosMonthlyPremium(1200, 'ANNUAL'), 100)
  assert.equal(ethosMonthlyPremium(300, 'QUARTERLY'), 100)
  assert.equal(ethosMonthlyPremium(600, 'SEMI_ANNUAL'), 100)
  assert.equal(ethosMonthlyPremium(55, 'something-else'), 55)
  assert.equal(ethosMonthlyPremium(null, 'MONTHLY'), null)
})
