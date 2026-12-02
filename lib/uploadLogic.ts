/**
 * Shared upload logic: build rows, resolve tables, and perform the full upload pipeline.
 * Used by the tree-based upload page (and optionally the old upload page).
 */
import { supabase } from './supabaseClient'
import { parseFile, parseRNAExcel, parseRNACommissionCSV, parseRNACommissionExcel } from './fileParser'
import type { PendingRowsPayload } from './dealTrackerUpload'

/**
 * Carriers whose commission CSV/Excel rows are built client-side and should not hit the DB
 * until Commission Report Save (same flow as deal tracker Next → commission dialog).
 * PDF-only routes (e.g. Corebridge/Sentinel commission PDF) use API insert and are unchanged.
 */
const DEFER_COMMISSION_ROWS_TO_DIALOG = new Set([
  'AETNA',
  'AMAM',
  'MOH',
  'RNA',
  'AFLAC',
  'AHL',
  'COREBRIDGE',
  'SENTINEL',
  'TRANSAMERICA',
])

/**
 * Commission rows for these carriers are held in memory until the user saves the Commission Report.
 */
export function shouldDeferCommissionRowsToDialog(carrierCode: string, fileType: FileKind): boolean {
  const c = (carrierCode || '').toUpperCase()
  if (fileType !== 'Commission') return false
  return DEFER_COMMISSION_ROWS_TO_DIALOG.has(c)
}

export type FileKind = 'Policy' | 'Commission'

export type ParsedRecord = {
  policyNumber: string
  data: Record<string, any>
}

export function parseNumber(value: any): number | null {
  if (value === null || value === undefined) return null
  const raw = String(value).trim()
  if (!raw) return null

  // Treat values in parentheses as negative (e.g. "(123.45)" => -123.45).
  const isParenNegative = /^\(.*\)$/.test(raw)
  const inner = isParenNegative ? raw.slice(1, -1) : raw

  // Strip currency symbols, commas, and any other non‑numeric characters except dot/minus.
  const cleaned = inner.replace(/[^0-9.\-]/g, '').trim()
  if (!cleaned) return null

  const n = Number(cleaned)
  if (Number.isNaN(n)) return null

  return isParenNegative && n > 0 ? -n : n
}

/** Parse date value: convert empty strings to null for PostgreSQL date columns. */
function parseDate(value: any): string | null {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  return s === '' ? null : s
}

/** Normalize policy number so same policy from different files/days matches for upsert (no date/time used). */
function normalizePolicyNumber(value: any): string {
  if (value == null) return ''
  return String(value).replace(/\s+/g, ' ').trim()
}

export function buildAmamPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(r.policyNumber),
      // Some AMAM exports label this column as "WritingAgent" and some as "Writing #"
      writingagent: d['WritingAgent'] ?? d['Writing #'] ?? d['Writing#'] ?? null,
      agentname_raw: d['AgentName'] ?? null,
      company: d['Company'] ?? null,
      status_raw: d['Status'] ?? null,
      dob_raw: d['DOB'] ?? null,
      policydate_raw: d['PolicyDate'] ?? null,
      paidtodate_raw: d['PaidtoDate'] ?? null,
      recvdate_raw: d['RecvDate'] ?? null,
      lastname: d['LastName'] ?? null,
      firstname: d['FirstName'] ?? null,
      mi: d['MI'] ?? null,
      plan: d['Plan'] ?? null,
      face_raw: d['Face'] ?? null,
      form: d['Form'] ?? null,
      mode_raw: d['Mode'] ?? null,
      modeprem_raw: d['ModePrem'] ?? null,
      address1: d['Address1'] ?? null,
      address2: d['Address2'] ?? null,
      address3: d['Address3'] ?? null,
      address4: d['Address4'] ?? null,
      state_raw: d['State'] ?? null,
      zip_raw: d['Zip'] ?? null,
      phone_raw: d['Phone'] ?? null,
      email_raw: d['Email'] ?? null,
      app_date_raw: d['App Date'] ?? null,
      wrtpct_raw: d['WrtPct'] ?? null,
      carrier_name: 'AMAM',
      source_file: fileName,
      source_format: 'AMAM_POLICY',
    }
  })
}

export function buildAmamCommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      statement_date: d['RptDate'] ? d['RptDate'] : null,
      policy_number: normalizePolicyNumber(d['Policy'] ?? r.policyNumber),
      // Support both "WritingAgent" and "Writing #"/"Writing#"
      writingagent: d['WritingAgent'] ?? d['Writing #'] ?? d['Writing#'] ?? null,
      insured_name: d['Insured'] ?? null,
      plan: d['Plan'] ?? null,
      issdate: d['IssDate'] ?? null,
      sex: d['Sex'] ?? null,
      age: d['Age'] != null ? Number(d['Age']) : null,
      anz_prem: parseNumber(d['Anz Prem']),
      pfee_prem: parseNumber(d['PFee Prem']),
      pln: d['Pln'] ?? null,
      adv_rate: parseNumber(d['Adv Rate']),
      com_rate: parseNumber(d['Com Rate']),
      adj_rate: parseNumber(d['Adj Rate']),
      advance: parseNumber(d['Advance']),
      adv_pfee: parseNumber(d['Adv PFee']),
      adv_bal: parseNumber(d['Adv Bal']),
      action: d['Action'] ?? null,
      freq: d['Freq'] ?? null,
      source_file: fileName,
      source_format: 'AMAM_COMMISSION',
    }
  })
}

export function buildMohCommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,

      company: d['Company'] ?? null,
      paid_producer: d['Paid Producer'] ?? null,
      mga_name: d['MGA Name'] ?? null,
      prod_num: d['Prod Num'] ?? null,
      policy_number: normalizePolicyNumber(d['Policy'] ?? r.policyNumber),
      insureds_name: d['Insureds Name'] ?? null,
      issue_state: d['Issue State'] ?? null,

      activity_date: d['Activity Date'] != null ? String(d['Activity Date']) : null,
      plan_code: d['Plan Code'] ?? null,
      issue_date: d['Issue Date'] != null ? String(d['Issue Date']) : null,
      paid_to_date: d['Paid To Date'] != null ? String(d['Paid To Date']) : null,
      age: d['Age'] != null ? Number(d['Age']) : null,
      mode: d['Mode'] ?? null,
      bill_type: d['Bill Type'] ?? null,
      mos: d['MOS'] ?? null,

      face_amount_thousands: parseNumber(d['Face Amount (000)']),
      comm_premium: parseNumber(d['Comm Premium']),
      dur: d['DUR'] ?? null,
      activity_type: d['Activity Type'] ?? null,
      split_pct: parseNumber(d['Split %']),
      comm_pct: parseNumber(d['Comm Pct']),
      comm_amt: parseNumber(d['Comm Amt']),
      adv_comm: parseNumber(d['Adv Comm']),
      comments: d['Comments'] ?? null,

      source_file: fileName,
      source_format: 'MOH_COMMISSION',
    }
  })
}

export function buildAetnaPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['POLICYNUMBER'] || r.policyNumber),
      companycode: d['COMPANYCODE'] ?? null,
      statuscategory: d['STATUSCATEGORY'] ?? null,
      statusdisplaytext: d['STATUSDISPLAYTEXT'] ?? null,
      product: d['PRODUCT'] ?? null,
      app_type: d['APP TYPE'] ?? null,
      apprecddate: parseDate(d['APPRECDDATE']),
      appsignaturedate: parseDate(d['APPSIGNATUREDATE']),
      origeffdate: parseDate(d['ORIGEFFDATE']),
      paidtodate: parseDate(d['PAIDTODATE']),
      issuedate: parseDate(d['ISSUEDATE']),
      termdate: parseDate(d['TERMDATE']),
      issuedpremium: parseNumber(d['ISSUEDPREMIUM']),
      currentannualpremium: parseNumber(d['CURRENTANNUALPREMIUM']),
      currentmodalpremium: parseNumber(d['CURRENTMODALPREMIUM']),
      draftday: d['DRAFTDAY'] ?? null,
      paymentmodedisplaytext: d['PAYMENTMODEDISPLAYTEXT'] ?? null,
      paymentmethoddisplaytext: d['PAYMENTMETHODDISPLAYTEXT'] ?? null,
      lastpaymentdate: parseDate(d['LASTPAYMENTDATE']),
      lastpayamt: parseNumber(d['LASTPAYAMT']),
      issuezip: d['ISSUEZIP'] ?? null,
      replacementind: d['REPLACEMENTIND'] ?? null,
      replcompanycode: d['REPLCOMPANYCODE'] ?? null,
      replpolicynumber: d['REPLPOLICYNUMBER'] ?? null,
      facevalue: parseNumber(d['FACEVALUE']),
      issuestate: d['ISSUESTATE'] ?? null,
      household_discount_pct: parseNumber(d['HOUSEHOLD DISCOUNT %']),
      multiple_policy_discount_pct: parseNumber(d['MULTIPLE POLICY DISCOUNT %']),
      longdescription: d['LONGDESCRIPTION'] ?? null,
      insuredname: d['INSUREDNAME'] ?? null,
      suffixtitle: d['SUFFIXTITLE'] ?? null,
      sex: d['SEX'] ?? null,
      birthdate: parseDate(d['BIRTHDATE']),
      addressline1: d['ADDRESSLINE1'] ?? null,
      addressline2: d['ADDRESSLINE2'] ?? null,
      addressline3: d['ADDRESSLINE3'] ?? null,
      city: d['CITY'] ?? null,
      state: d['STATE'] ?? null,
      postalcode: d['POSTALCODE'] ?? null,
      phone1: d['PHONE1'] ?? null,
      email: d['EMAIL'] ?? null,
      issueage: d['ISSUEAGE'] != null ? Number(d['ISSUEAGE']) : null,
      agentnumber: d['AGENTNUMBER'] ?? null,
      agentcompletename: d['AGENTCOMPLETENAME'] ?? null,
      splitlevel: d['SPLITLEVEL'] ?? null,
      split_pct: d['SPLIT %'] ?? null,
      original_status: d['STATUSDISPLAYTEXT'] ?? d['STATUSCATEGORY'] ?? null,
      status_normalized: null,
      source_file: fileName,
      source_format: 'AETNA_POLICY',
    }
  })
}

export function buildAetnaCommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      company: d['COMPANY'] ?? null,
      commissiontype: d['COMMISSIONTYPE'] ?? null,
      writingagentnumber: d['WRITINGAGENTNUMBER'] ?? null,
      writingagentname: d['WRITINGAGENTNAME'] ?? null,
      client: d['CLIENT'] ?? null,
      policy_number: normalizePolicyNumber(d['POLICYNUMBER'] ?? r.policyNumber),
      commissioncategory: d['COMMISSIONCATEGORY'] ?? null,
      appdate: parseDate(d['APPDATE']),
      state: d['STATE'] ?? null,
      product: d['PRODUCT'] ?? null,
      effectivedate: parseDate(d['EFFECTIVEDATE']),
      premiumduedate: parseDate(d['PREMIUMDUEDATE']),
      commissionablepremium: parseNumber(d['COMMISSIONABLEPREMIUM']),
      split_pct: d['SPLIT%'] ?? null,
      rate_pct: d['RATE%'] ?? null,
      monthsadvanced: d['MONTHSADVANCED'] ?? null,
      commissionamount: parseNumber(d['COMMISSIONAMOUNT']),
      mode: d['MODE'] ?? null,
      replpoleffdate: parseDate(d['REPLPOLEFFDATE']),
      commissionpaiddate: parseDate(d['COMMISSIONPAIDDATE']),
      longdescription: d['LONGDESCRIPTION'] ?? null,
      statement_date: null,
      transaction_type: null,
      source_file: fileName,
      source_format: 'AETNA_COMMISSION',
    }
  })
}

/** AFLAC (Safe Harbor) policy CSV: same layout as Aetna (COMPANYCODE, POLICYNUMBER, STATUSCATEGORY, etc.). */
export function buildAflacPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['POLICYNUMBER'] || r.policyNumber),
      companycode: d['COMPANYCODE'] ?? null,
      statuscategory: d['STATUSCATEGORY'] ?? null,
      statusdisplaytext: d['STATUSDISPLAYTEXT'] ?? null,
      product: d['PRODUCT'] ?? null,
      app_type: d['APP TYPE'] ?? null,
      apprecddate: parseDate(d['APPRECDDATE']),
      appsignaturedate: parseDate(d['APPSIGNATUREDATE']),
      origeffdate: parseDate(d['ORIGEFFDATE']),
      paidtodate: parseDate(d['PAIDTODATE']),
      issuedate: parseDate(d['ISSUEDATE']),
      termdate: parseDate(d['TERMDATE']),
      issuedpremium: parseNumber(d['ISSUEDPREMIUM']),
      currentannualpremium: parseNumber(d['CURRENTANNUALPREMIUM']),
      currentmodalpremium: parseNumber(d['CURRENTMODALPREMIUM']),
      draftday: d['DRAFTDAY'] ?? null,
      paymentmodedisplaytext: d['PAYMENTMODEDISPLAYTEXT'] ?? null,
      paymentmethoddisplaytext: d['PAYMENTMETHODDISPLAYTEXT'] ?? null,
      lastpaymentdate: parseDate(d['LASTPAYMENTDATE']),
      lastpayamt: parseNumber(d['LASTPAYAMT']),
      issuezip: d['ISSUEZIP'] ?? null,
      replacementind: d['REPLACEMENTIND'] ?? null,
      replcompanycode: d['REPLCOMPANYCODE'] ?? null,
      replpolicynumber: d['REPLPOLICYNUMBER'] ?? null,
      facevalue: parseNumber(d['FACEVALUE']),
      issuestate: d['ISSUESTATE'] ?? null,
      household_discount_pct: parseNumber(d['HOUSEHOLD DISCOUNT %']),
      multiple_policy_discount_pct: parseNumber(d['MULTIPLE POLICY DISCOUNT %']),
      longdescription: d['LONGDESCRIPTION'] ?? null,
      insuredname: d['INSUREDNAME'] ?? null,
      suffixtitle: d['SUFFIXTITLE'] ?? null,
      sex: d['SEX'] ?? null,
      birthdate: parseDate(d['BIRTHDATE']),
      addressline1: d['ADDRESSLINE1'] ?? null,
      addressline2: d['ADDRESSLINE2'] ?? null,
      addressline3: d['ADDRESSLINE3'] ?? null,
      city: d['CITY'] ?? null,
      state: d['STATE'] ?? null,
      postalcode: d['POSTALCODE'] ?? null,
      phone1: d['PHONE1'] ?? null,
      email: d['EMAIL'] ?? null,
      issueage: d['ISSUEAGE'] != null ? Number(d['ISSUEAGE']) : null,
      agentnumber: d['AGENTNUMBER'] ?? null,
      agentcompletename: d['AGENTCOMPLETENAME'] ?? null,
      splitlevel: d['SPLITLEVEL'] ?? null,
      split_pct: d['SPLIT %'] ?? null,
      original_status: d['STATUSDISPLAYTEXT'] ?? d['STATUSCATEGORY'] ?? null,
      status_normalized: null,
      source_file: fileName,
      source_format: 'AFLAC_POLICY',
    }
  })
}

/** AFLAC (Safe Harbor) commission CSV: Commission Details sheet (COMPANY, POLICYNUMBER, COMMISSIONAMOUNT, etc.). */
export function buildAflacCommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      company: d['COMPANY'] ?? null,
      commissiontype: d['COMMISSIONTYPE'] ?? null,
      writingagentnumber: d['WRITINGAGENTNUMBER'] ?? null,
      writingagentname: d['WRITINGAGENTNAME'] ?? null,
      client: d['CLIENT'] ?? null,
      policy_number: normalizePolicyNumber(d['POLICYNUMBER'] ?? r.policyNumber),
      commissioncategory: d['COMMISSIONCATEGORY'] ?? null,
      appdate: parseDate(d['APPDATE']),
      state: d['STATE'] ?? null,
      product: d['PRODUCT'] ?? null,
      effectivedate: parseDate(d['EFFECTIVEDATE']),
      premiumduedate: parseDate(d['PREMIUMDUEDATE']),
      commissionablepremium: parseNumber(d['COMMISSIONABLEPREMIUM']),
      split_pct: d['SPLIT%'] ?? null,
      rate_pct: d['RATE%'] ?? null,
      monthsadvanced: d['MONTHSADVANCED'] ?? null,
      commissionamount: parseNumber(d['COMMISSIONAMOUNT']),
      mode: d['MODE'] ?? null,
      replpoleffdate: parseDate(d['REPLPOLEFFDATE']),
      commissionpaiddate: parseDate(d['COMMISSIONPAIDDATE']),
      longdescription: d['LONGDESCRIPTION'] ?? null,
      statement_date: null,
      transaction_type: null,
      source_file: fileName,
      source_format: 'AFLAC_COMMISSION',
    }
  })
}

/**
 * Normalize US-style "M/D/YY" / "MM/DD/YYYY" date strings to YYYY-MM-DD so PostgreSQL DATE
 * columns parse them unambiguously (avoids 2-digit year being read as 1925 etc.).
 * Used for Transamerica commission XLS where dates render as "5/14/25".
 */
function parseUsShortDate(value: any): string | null {
  if (value == null) return null
  const s = String(value).trim()
  if (!s) return null
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (m) {
    const yyyy = m[3].length === 2 ? '20' + m[3] : m[3]
    const mm = String(parseInt(m[1], 10)).padStart(2, '0')
    const dd = String(parseInt(m[2], 10)).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}`
  }
  return s
}

export function buildTransamericaCommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    const paidDate = parseUsShortDate(d['Paid Date'])
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      commission_agent_name: d['Commission Agent Name'] ?? null,
      commission_agent_number: d['Commission Agent Number'] ?? null,
      commission_agent_status: d['Commission Agent Status'] ?? null,
      commission_agent_contracted_date: parseUsShortDate(d['Commission Agent Contracted Date']),
      commission_agent_terminated_date: parseUsShortDate(d['Commission Agent Terminated Date']),
      company: d['Company'] ?? null,
      statement_date: parseUsShortDate(d['Statement Date']),
      writing_agent_name: d['Writing Agent Name'] ?? null,
      writing_agent_number: d['Writing Agent Number'] ?? null,
      source: d['Source'] ?? null,
      policy_number: normalizePolicyNumber(d['Policy Number'] ?? r.policyNumber),
      initial_prem_indicator: d['Initial Prem Indicator'] ?? null,
      insured_name: d['Insured Name'] ?? null,
      plan_code: d['Plan Code'] ?? null,
      product_type: d['Product Type'] ?? null,
      issue_date: parseUsShortDate(d['Issue Date']),
      paid_date: paidDate,
      commissionpaiddate: paidDate,
      billing_frequency: d['Billing Frequency'] ?? null,
      comm_type: d['Comm type'] ?? d['Comm Type'] ?? null,
      amount_invested: parseNumber(d['Amount Invested']),
      comm_premium_or_gross_comm: parseNumber(d['Comm Premium or Gross Comm']),
      psop: parseNumber(d['PSOP']),
      split_pct: parseNumber(d['Split%']),
      comm_pct: parseNumber(d['Comm%']),
      comm_amount: parseNumber(d['Comm Amount']),
      earned_adv_pct: parseNumber(d['Earned Adv %']),
      earned_adv_amount: parseNumber(d['Earned Adv Amount']),
      source_file: fileName,
      source_format: 'TRANSAMERICA_COMMISSION',
    }
  })
}

export function buildTransamericaPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Policy Number'] ?? r.policyNumber),
      status: d['Status'] ?? null,
      owner_name: d['Owner Name'] ?? null,
      product_type: d['Product Type'] ?? null,
      issue_state: d['Issue State'] ?? null,
      face_amount: parseNumber(d['Face Amount']),
      premium: parseNumber(d['Premium']),
      premium_due_date: d['Premium Due Date'] != null ? String(d['Premium Due Date']) : null,
      expiry_date: d['Expiry Date'] != null ? String(d['Expiry Date']) : null,
      billing_mode: d['Billing Mode'] ?? null,
      issue_date: d['Issue Date'] != null ? String(d['Issue Date']) : null,
      insured_name: d['Insured Name'] ?? null,
      product_class: d['Product Class'] ?? null,
      product_code: d['Product Code'] ?? null,
      owner_address_line_1: d['Owner Address Line 1'] ?? null,
      owner_address_line_2: d['Owner Address Line 2'] ?? null,
      owner_city: d['Owner City'] ?? null,
      owner_state_code: d['Owner State Code'] ?? null,
      owner_zip_code: d['Owner Zip Code'] ?? null,
      source_file: fileName,
      source_format: 'TRANSAMERICA_POLICY',
    }
  })
}

export function buildMohPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    const policyNumber = d['POLICY_NUMBER'] ?? r.policyNumber
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(policyNumber),
      
      // Basic policy info
      carrier_name: d['CARRIER_NAME'] ?? null,
      policy_effective_dte: d['POLICY_EFFECTIVE_DTE'] ?? d['POLICY_EFFECTIVE'] ?? null,
      policy_issue_dte: d['POLICY_ISSUE_DTE'] ?? d['ISSUED'] ?? null,
      policy_term_dte: d['POLICY_TERM_DTE'] ?? null,
      policy_status_nme: d['POLICY_STATUS_NME'] ?? d['STATUS_NAME'] ?? null,
      
      // Insured info (primary)
      insured_nme: d['INSURED_NME'] ?? d['INSURED_FULL_NME'] ?? null,
      insured_age_at_issue: parseNumber(d['INSURED_AGE_AT_ISSUE'] ?? d['CASE_AGE']),
      insured_dob: d['INSURED_DOB'] ?? null,
      insured_gender: d['INSURED_GENDER'] ?? null,
      insured_address_line_1: d['INSURED_ADDRESS_LINE_1'] ?? null,
      insured_address_line_2: d['INSURED_ADDRESS_LINE_2'] ?? null,
      insured_city_name: d['INSURED_CITY_NAME'] ?? null,
      insured_state: d['INSURED_STATE'] ?? null,
      insured_zipcde: d['INSURED_ZIPCDE'] ?? null,
      insured_party_phone: d['INSURED_PARTY_PHONE'] ?? null,
      insured_email_address: d['INSURED_EMAIL_ADDRESS'] ?? null,
      
      // Owner info (primary)
      owner_nme: d['OWNER_NME'] ?? null,
      owner_dob: d['OWNER_DOB'] ?? null,
      owner_gender: d['OWNER_GENDER'] ?? null,
      
      // Insured info (secondary)
      insured2_nme: d['INSURED2_NME'] ?? d['SECOND_INSD_FULL_NAME'] ?? null,
      insured2_age_at_issue: parseNumber(d['INSURED2_AGE_AT_ISSUE']),
      insured2_dob: d['INSURED2_DOB'] ?? null,
      insured2_gender: d['INSURED2_GENDER'] ?? null,
      insured2_party_phone: d['INSURED2_PARTY_PHONE'] ?? null,
      insured2_email_address: d['INSURED2_EMAIL_ADDRESS'] ?? null,
      
      // Owner info (secondary)
      owner2_nme: d['OWNER2_NME'] ?? null,
      owner2_dob: d['OWNER2_DOB'] ?? null,
      owner2_gender: d['OWNER2_GENDER'] ?? null,
      
      // Premium and billing
      bill_mode: d['BILL_MODE'] ?? null,
      premium: parseNumber(d['PREMIUM']),
      annual_premium: parseNumber(d['ANNUAL_PREMIUM'] ?? d['ANNUALIZED_PREMIUM_AMT']),
      paid_to_dte: d['PAID_TO_DTE'] ?? null,
      
      // Application info
      app_signed_dte: d['APP_SIGNED_DTE'] ?? d['APPLICATION_SIGNED'] ?? null,
      app_submission_method_nme: d['APP_SUBMISSION_METHOD_NME'] ?? null,
      app_issue_state_cde: d['APP_ISSUE_STATE_CDE'] ?? d['SIGNED_STATE'] ?? null,
      application_received_dte: d['APPLICATION_RECEIVED_DTE'] ?? d['CARRIER_RECEIVED'] ?? null,
      
      // Writing agent (primary)
      wrt_agt_nme: d['WRT_AGT_NME'] ?? d['WRITING_PRODUCER1_NAME'] ?? null,
      wrt_agt_prod_num: d['WRT_AGT_PROD_NUM'] ?? d['WRITING_PRODUCER1_NUMBER'] ?? null,
      wrt_agt_npn: d['WRT_AGT_NPN'] ?? null,
      wrt_agt_comm_split: d['WRT_AGT_COMM_SPLIT'] ?? null,
      wrt_agt_address_line_1: d['WRT_AGT_ADDRESS_LINE_1'] ?? null,
      wrt_agt_address_line_2: d['WRT_AGT_ADDRESS_LINE_2'] ?? null,
      wrt_agt_city_name: d['WRT_AGT_CITY_NAME'] ?? null,
      wrt_agt_state: d['WRT_AGT_STATE'] ?? null,
      wrt_agt_zip_code: d['WRT_AGT_ZIP_CODE'] ?? null,
      wrt_agt_phone_number: d['WRT_AGT_PHONE_NUMBER'] ?? null,
      wrt_agt_email_address: d['WRT_AGT_EMAIL_ADDRESS'] ?? null,
      
      // Writing agent (secondary)
      wrt_agt2_nme: d['WRT_AGT2_NME'] ?? d['WRITING_PRODUCER2_NAME'] ?? null,
      wrt_agt2_prod_num: d['WRT_AGT2_PROD_NUM'] ?? d['WRITING_PRODUCER2_NUMBER'] ?? null,
      wrt_agt2_npn: d['WRT_AGT2_NPN'] ?? null,
      wrt_agt2_comm_split: d['WRT_AGT2_COMM_SPLIT'] ?? null,
      wrt_agt2_address_line_1: d['WRT_AGT2_ADDRESS_LINE_1'] ?? null,
      wrt_agt2_address_line_2: d['WRT_AGT2_ADDRESS_LINE_2'] ?? null,
      wrt_agt2_city_name: d['WRT_AGT2_CITY_NAME'] ?? null,
      wrt_agt2_state: d['WRT_AGT2_STATE'] ?? null,
      wrt_agt2_zip_code: d['WRT_AGT2_ZIP_CODE'] ?? null,
      wrt_agt2_phone_number: d['WRT_AGT2_PHONE_NUMBER'] ?? null,
      wrt_agt2_email_address: d['WRT_AGT2_EMAIL_ADDRESS'] ?? null,
      
      // Product info
      line_of_business_nme: d['LINE_OF_BUSINESS_NME'] ?? d['LINE_OF_BUSINESS'] ?? null,
      product_type_nme: d['PRODUCT_TYPE_NME'] ?? null,
      product_desc: d['PRODUCT_DESC'] ?? d['PRODUCT_NAME'] ?? null,
      
      // Policy values
      surrender_value_amt: parseNumber(d['SURRENDER_VALUE_AMT']),
      cash_accumulation_value: parseNumber(d['CASH_ACCUMULATION_VALUE']),
      face_amt: parseNumber(d['FACE_AMT'] ?? d['FACE_AMOUNT']),
      flat_extra_amt: parseNumber(d['FLAT_EXTRA_AMT']),
      initial_interest_rate: parseNumber(d['INITIAL_INTEREST_RATE']),
      account_value: parseNumber(d['ACCOUNT_VALUE']),
      next_renewal_dte: d['NEXT_RENEWAL_DTE'] ?? null,
      
      // Underwriting and replacement
      underwriting_class: d['UNDERWRITING_CLASS'] ?? null,
      ssn_tin_num: d['SSN_TIN_NUM'] ?? null,
      replacement_policy_number: d['REPLACEMENT_POLICY_NUMBER'] ?? null,
      replaced_carrier_nme: d['REPLACED_CARRIER_NME'] ?? null,
      replacement_type: d['REPLACEMENT_TYPE'] ?? null,
      primary_insured_age_cur_num: parseNumber(d['PRIMARY_INSURED_AGE_CUR_NUM']),

      source_file: fileName,
      source_format: 'MOH_POLICY',
    }
  })
}

/** CoreBridge policy CSV: Writing/Servicing Agent, Agent Number, Agency Number, Policy Number, Product Name, Insured Name, Insured Birth, Owner Name, Face Amount, Premium, Billable Premium, Billing Frequency, Billing Method, Policy Status, Product Type, Premium Due Date, Date of Issue, Effective Date, Term Duration */
export function buildCorebridgePolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    const policyNum = d['Policy Number'] ?? d['Policy number'] ?? r.policyNumber
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(policyNum),

      writing_servicing_agent: d['Writing/Servicing Agent'] ?? null,
      agent_number: d['Agent Number'] ?? null,
      agency_number: d['Agency Number'] ?? null,
      product_name: d['Product Name'] ?? null,
      insured_name: d['Insured Name'] ?? null,
      insured_birth: d['Insured Birth'] != null ? String(d['Insured Birth']) : null,
      owner_name: d['Owner Name'] ?? null,
      face_amount: parseNumber(d['Face Amount']),
      premium: parseNumber(d['Premium']),
      billable_premium: parseNumber(d['Billable Premium']),
      billing_frequency: d['Billing Frequency'] ?? null,
      billing_method: d['Billing Method'] ?? null,
      policy_status: d['Policy Status'] ?? null,
      product_type: d['Product Type'] ?? null,
      premium_due_date: d['Premium Due Date'] != null ? String(d['Premium Due Date']) : null,
      date_of_issue: (d['Date of Issue  '] ?? d['Date of Issue'] ?? d['Date of Issue ']) != null ? String(d['Date of Issue  '] ?? d['Date of Issue'] ?? d['Date of Issue ']) : null,
      effective_date: d['Effective Date'] != null ? String(d['Effective Date']) : null,
      term_duration: d['Term Duration'] != null ? String(d['Term Duration']) : null,

      source_file: fileName,
      source_format: 'COREBRIDGE_POLICY',
    }
  })
}

/** Liberty policy CSV: Policy, Plan, Agent, Insured (or Insured Name), Status, Submitted, Issued, Paid To, Premium */
export function buildLibertyPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Policy'] ?? r.policyNumber),

      plan: d['Plan'] ?? null,
      agent: d['Agent'] ?? null,
      insured: (d['Insured'] ?? d['Insured Name'] ?? '').toString().trim() || null,
      status: d['Status'] ?? null,
      submitted: d['Submitted'] != null ? String(d['Submitted']) : null,
      issued: d['Issued'] != null ? String(d['Issued']) : null,
      paid_to: d['Paid To'] ?? null,
      premium: parseNumber(d['Premium']),

      source_file: fileName,
      source_format: 'LIBERTY_POLICY',
    }
  })
}

/** Round premium-like values to cents (Ethos exports float noise such as 150.07000732421875). */
function roundMoney(value: any): number | null {
  const n = parseNumber(value)
  return n == null ? null : Math.round(n * 100) / 100
}

/** Ethos policy CSV (policies.csv export): Name, Policy ID, Status, Product, Carrier, Premium, Premium Mode, Coverage, dates, Agent *, Split Agent *, ... */
export function buildEthosPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  const text = (v: any): string | null => {
    if (v == null) return null
    const s = String(v).trim()
    return s === '' ? null : s
  }
  const age = (v: any): number | null => {
    const n = parseNumber(v)
    return n == null ? null : Math.round(n)
  }
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Policy ID'] ?? r.policyNumber),

      insured_name: text(d['Name']),
      status: text(d['Status']),
      product: text(d['Product']),
      product_name: text(d['Product Name']),
      underwriting_carrier: text(d['Carrier']),
      premium: roundMoney(d['Premium']),
      premium_mode: text(d['Premium Mode']),
      coverage: parseNumber(d['Coverage']),
      created_date: parseDate(d['Created Date']),
      submission_date: parseDate(d['Submission Date']),
      effective_date: parseDate(d['Effective Date']),
      policy_effective_date: parseDate(d['Policy Effective Date']),
      paid_to_date: parseDate(d['Paid to date'] ?? d['Paid To Date']),
      agent_name: text(d['Agent Name']),
      agent_npn: text(d['Agent NPN']),
      agent_email: text(d['Agent Email']),
      partner_role: text(d['Partner Role']),
      email: text(d['Email']),
      phone: text(d['Phone']),
      age: age(d['Age']),
      state: text(d['State']),
      gender: text(d['gender'] ?? d['Gender']),
      policy_term: text(d['Policy Term']),
      annual_target_premium: roundMoney(d['Annual Target Premium']),
      qualifying_premium: roundMoney(d['Qualifying Premium']),
      mode: text(d['Mode']),
      c360_link: text(d['C360 Link']),
      split_agent_name_1: text(d['Split Agent Name 1']),
      split_agent_email_1: text(d['Split Agent Email 1']),
      split_agent_npn_1: text(d['Split Agent NPN 1']),
      split_agent_pct_1: text(d['Split Agent Percentage 1']),
      split_agent_name_2: text(d['Split Agent Name 2']),
      split_agent_email_2: text(d['Split Agent Email 2']),
      split_agent_npn_2: text(d['Split Agent NPN 2']),
      split_agent_pct_2: text(d['Split Agent Percentage 2']),

      source_file: fileName,
      source_format: 'ETHOS_POLICY',
    }
  })
}

/** Sentinel policy CSV: Policy Number, Client Name, Joint Client Name, Line Of Business, Product Description, Issue Date, Purchase Premium $, Balance $, Surrender $, Annual Premium $, Tax Qualified, Tax Account Type, Status, Reason, Writing Agent, Writing Agent Name, Split Agent, Split Agent Name, Servicing Agent, Servicing Agent Name */
export function buildSentinelPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Policy Number'] ?? r.policyNumber),

      client_name: d['Client Name'] ?? null,
      joint_client_name: d['Joint Client Name'] ?? null,
      line_of_business: d['Line Of Business'] ?? null,
      product_description: d['Product Description'] ?? null,
      issue_date: d['Issue Date'] != null ? String(d['Issue Date']) : null,
      purchase_premium: parseNumber(d['Purchase Premium $']),
      balance_amount: parseNumber(d['Balance $']),
      surrender_amount: parseNumber(d['Surrender $']),
      annual_premium: parseNumber(d['Annual Premium $']),
      tax_qualified: d['Tax Qualified'] ?? null,
      tax_account_type: d['Tax Account Type'] ?? null,
      status: d['Status'] ?? null,
      status_reason: d['Reason'] ?? null,
      writing_agent_code: d['Writing Agent'] ?? null,
      writing_agent_name: d['Writing Agent Name'] ?? null,
      split_agent_code: d['Split Agent'] ?? null,
      split_agent_name: d['Split Agent Name'] ?? null,
      servicing_agent_code: d['Servicing Agent'] ?? null,
      servicing_agent_name: d['Servicing Agent Name'] ?? null,

      source_file: fileName,
      source_format: 'SENTINEL_POLICY',
    }
  })
}

/**
 * Americo policy export: Policies -> Search grid, scraped via scripts/carrier/
 * scrape-policies-americo(-gologin).js since the portal has no direct "download
 * policies" button. Columns match that grid exactly: Policy #, Insured, Agent,
 * Agent #, Product, Policy Status, Status Date, Received Date, Effective Date,
 * Terminated Date, Annualized Premium. Dates come as "M/D/YY" (e.g. "8/10/26"),
 * same as Transamerica's export, so we reuse parseUsShortDate to avoid 2-digit-
 * year misparsing in the DATE columns.
 */
export function buildAmericoPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Policy #'] ?? r.policyNumber),

      insured: d['Insured'] ?? null,
      agent_name: d['Agent'] ?? null,
      agent_number: d['Agent #'] ?? null,
      product: d['Product'] ?? null,
      policy_status: d['Policy Status'] ?? null,
      status_date: parseUsShortDate(d['Status Date']),
      received_date: parseUsShortDate(d['Received Date']),
      effective_date: parseUsShortDate(d['Effective Date']),
      terminated_date: parseUsShortDate(d['Terminated Date']),
      annualized_premium: parseNumber(d['Annualized Premium']),

      original_status: d['Policy Status'] ?? null,
      status_normalized: null,
      source_file: fileName,
      source_format: 'AMERICO_POLICY',
    }
  })
}

/** RNA policy Excel (Certificates By Agent): parser adds Agent_ID, Agent_Name; block headers: Insured Name, Owner Name, Certificate Number, Product ID, Current Contract Status, etc. */
export function buildRNAPolicyRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  return records.map((r, idx) => {
    const d = r.data
    return {
      agency_carrier_id: agencyCarrierId,
      file_id: fileId,
      row_number: idx + 1,
      policy_number: normalizePolicyNumber(d['Certificate Number'] ?? r.policyNumber),

      agent_id: d['Agent_ID'] ?? null,
      agent_name: d['Agent_Name'] ?? null,
      insured_name: d['Insured Name'] ?? null,
      owner_name: d['Owner Name'] ?? null,
      product_id: d['Product ID'] ?? null,
      current_contract_status: d['Current Contract Status'] ?? null,
      current_contract_status_reason: d['Current Contract Status Reason'] ?? null,
      application_entry_date: d['Application Entry Date'] != null ? String(d['Application Entry Date']) : null,
      certificate_activation_date: d['Certificate Activation Date'] != null ? String(d['Certificate Activation Date']) : null,
      issue_age: d['Issue Age'] != null ? String(d['Issue Age']) : null,

      source_file: fileName,
      source_format: 'RNA_POLICY',
    }
  })
}

/** RNA commission CSV (Commission Statement): ADVANCE and Earned sections with Certificate, Insured's Name, amounts, etc. */
/** Aggregates by policy_number so one row per policy with summed advance_amount + earned_amount (upsert keeps one row per policy). */
export function buildRNACommissionRows(records: ParsedRecord[], agencyCarrierId: string, fileId: string, fileName: string) {
  const byPolicy = new Map<string, {
    policy_number: string
    advance_amount: number
    earned_amount: number
    insured_name: string | null
    product_id: string | null
    issue_date: string | null
    effective_date: string | null
    mode: string | null
    description: string | null
    premium: number | null
    comm_pct: number | null
    paid_to_date: string | null
    activity_type: string | null
    split_pct: number | null
    comments: string | null
    agent_name: string | null
    agent_id: string | null
    row_number: number
  }>()

  records.forEach((r, idx) => {
    const d = r.data
    const advanceAmt = d['Advance Amount'] != null ? (typeof d['Advance Amount'] === 'number' ? d['Advance Amount'] : parseNumber(d['Advance Amount'])) : 0
    const earnedAmt = d['Earned'] != null ? (typeof d['Earned'] === 'number' ? d['Earned'] : parseNumber(d['Earned'])) : 0
    const policyNumber = normalizePolicyNumber(r.policyNumber)
    if (!policyNumber) return

    const existing = byPolicy.get(policyNumber)
    const numAdv = typeof advanceAmt === 'number' && !Number.isNaN(advanceAmt) ? advanceAmt : 0
    const numEarned = typeof earnedAmt === 'number' && !Number.isNaN(earnedAmt) ? earnedAmt : 0

    if (existing) {
      existing.advance_amount += numAdv
      existing.earned_amount += numEarned
      existing.row_number = idx + 1
      if ((d['Comment'] ?? '').toString().trim()) existing.comments = (existing.comments ? existing.comments + '; ' : '') + (d['Comment'] ?? '')
      return
    }

    const activityType = d['Description'] ?? d['1st Yr Rnwl'] ?? null
    byPolicy.set(policyNumber, {
      policy_number: policyNumber,
      advance_amount: numAdv,
      earned_amount: numEarned,
      insured_name: d["Insured's Name"] ?? null,
      product_id: d['Product ID'] ?? null,
      issue_date: d['Issue Date'] != null ? String(d['Issue Date']) : null,
      effective_date: d['Effective Date'] != null ? String(d['Effective Date']) : null,
      mode: d['Mode'] ?? null,
      description: d['Description'] ?? null,
      premium: d['Premium'] != null ? (typeof d['Premium'] === 'number' ? d['Premium'] : parseNumber(d['Premium'])) : null,
      comm_pct: d['Comm%'] != null ? (typeof d['Comm%'] === 'number' ? d['Comm%'] : parseNumber(d['Comm%'])) : null,
      paid_to_date: d['Paid To Date'] != null ? String(d['Paid To Date']) : null,
      activity_type: activityType != null ? String(activityType) : null,
      split_pct: d['Split %'] != null ? (typeof d['Split %'] === 'number' ? d['Split %'] : parseNumber(d['Split %'])) : null,
      comments: d['Comment'] ?? null,
      agent_name: d['Agent_Name'] ?? null,
      agent_id: d['Agent_ID'] ?? null,
      row_number: idx + 1,
    })
  })

  return Array.from(byPolicy.values()).map(row => ({
    agency_carrier_id: agencyCarrierId,
    file_id: fileId,
    row_number: row.row_number,
    policy_number: row.policy_number,
    insured_name: row.insured_name,
    product_id: row.product_id,
    issue_date: row.issue_date,
    effective_date: row.effective_date,
    mode: row.mode,
    description: row.description,
    premium: row.premium,
    comm_pct: row.comm_pct,
    advance_amount: row.advance_amount,
    earned_amount: row.earned_amount,
    paid_to_date: row.paid_to_date,
    activity_type: row.activity_type,
    split_pct: row.split_pct,
    comments: row.comments,
    agent_name: row.agent_name,
    agent_id: row.agent_id,
    statement_date: null,
    source_file: fileName,
    source_format: 'RNA_COMMISSION',
  }))
}

type TargetTable = 'aetna_policies' | 'aetna_commissions' | 'amam_policies' | 'amam_commissions' | 'transamerica_policies' | 'transamerica_commissions' | 'moh_policies' | 'moh_commissions' | 'corebridge_policies' | 'corebridge_commissions' | 'liberty_policies' | 'liberty_commissions' | 'rna_policies' | 'rna_commissions' | 'aflac_policies' | 'aflac_commissions' | 'sentinel_policies' | 'sentinel_commissions' | 'ahl_policies' | 'ahl_commissions' | 'americo_policies' | 'americo_commissions' | 'ethos_policies'

export function resolveTargetTable(carrierCode: string, fileType: FileKind): TargetTable {
  if (carrierCode === 'ETHOS' && fileType === 'Policy') return 'ethos_policies'
  if (carrierCode === 'AETNA' && fileType === 'Policy') return 'aetna_policies'
  if (carrierCode === 'AETNA' && fileType === 'Commission') return 'aetna_commissions'
  if (carrierCode === 'AMAM' && fileType === 'Policy') return 'amam_policies'
  if (carrierCode === 'AMAM' && fileType === 'Commission') return 'amam_commissions'
  if (carrierCode === 'TRANSAMERICA' && fileType === 'Policy') return 'transamerica_policies'
  if (carrierCode === 'TRANSAMERICA' && fileType === 'Commission') return 'transamerica_commissions'
  if (carrierCode === 'MOH' && fileType === 'Policy') return 'moh_policies'
  if (carrierCode === 'MOH' && fileType === 'Commission') return 'moh_commissions'
  if (carrierCode === 'COREBRIDGE' && fileType === 'Policy') return 'corebridge_policies'
  if (carrierCode === 'COREBRIDGE' && fileType === 'Commission') return 'corebridge_commissions'
  if (carrierCode === 'LIBERTY' && fileType === 'Policy') return 'liberty_policies'
  if (carrierCode === 'LIBERTY' && fileType === 'Commission') return 'liberty_commissions'
  if (carrierCode === 'RNA' && fileType === 'Policy') return 'rna_policies'
  if (carrierCode === 'RNA' && fileType === 'Commission') return 'rna_commissions'
  if (carrierCode === 'AFLAC' && fileType === 'Policy') return 'aflac_policies'
  if (carrierCode === 'AFLAC' && fileType === 'Commission') return 'aflac_commissions'
  if (carrierCode === 'SENTINEL' && fileType === 'Policy') return 'sentinel_policies'
  if (carrierCode === 'SENTINEL' && fileType === 'Commission') return 'sentinel_commissions'
  if (carrierCode === 'AHL' && fileType === 'Policy') return 'ahl_policies'
  if (carrierCode === 'AHL' && fileType === 'Commission') return 'ahl_commissions'
  if (carrierCode === 'AMERICO' && fileType === 'Policy') return 'americo_policies'
  if (carrierCode === 'AMERICO' && fileType === 'Commission') return 'americo_commissions'
  throw new Error(`Unsupported carrier/file type combination: ${carrierCode} / ${fileType}`)
}

export function resolveSourceFormat(carrierCode: string, fileType: FileKind): string | null {
  if (carrierCode === 'AETNA' && fileType === 'Policy') return 'AETNA_POLICY'
  if (carrierCode === 'AETNA' && fileType === 'Commission') return 'AETNA_COMMISSION'
  if (carrierCode === 'AMAM' && fileType === 'Policy') return 'AMAM_POLICY'
  if (carrierCode === 'AMAM' && fileType === 'Commission') return 'AMAM_COMMISSION'
  if (carrierCode === 'TRANSAMERICA' && fileType === 'Policy') return 'TRANSAMERICA_POLICY'
  if (carrierCode === 'TRANSAMERICA' && fileType === 'Commission') return 'TRANSAMERICA_COMMISSION'
  if (carrierCode === 'MOH' && fileType === 'Policy') return 'MOH_POLICY'
  if (carrierCode === 'MOH' && fileType === 'Commission') return 'MOH_COMMISSION'
  if (carrierCode === 'COREBRIDGE' && fileType === 'Policy') return 'COREBRIDGE_POLICY'
  if (carrierCode === 'COREBRIDGE' && fileType === 'Commission') return 'COREBRIDGE_COMMISSION'
  if (carrierCode === 'LIBERTY' && fileType === 'Policy') return 'LIBERTY_POLICY'
  if (carrierCode === 'LIBERTY' && fileType === 'Commission') return 'LIBERTY_COMMISSION'
  if (carrierCode === 'RNA' && fileType === 'Policy') return 'RNA_POLICY'
  if (carrierCode === 'RNA' && fileType === 'Commission') return 'RNA_COMMISSION'
  if (carrierCode === 'AFLAC' && fileType === 'Policy') return 'AFLAC_POLICY'
  if (carrierCode === 'AFLAC' && fileType === 'Commission') return 'AFLAC_COMMISSION'
  if (carrierCode === 'SENTINEL' && fileType === 'Policy') return 'SENTINEL_POLICY'
  if (carrierCode === 'SENTINEL' && fileType === 'Commission') return 'SENTINEL_COMMISSION'
  if (carrierCode === 'AHL' && fileType === 'Policy') return 'AHL_POLICY'
  if (carrierCode === 'AHL' && fileType === 'Commission') return 'AHL_COMMISSION'
  if (carrierCode === 'AMERICO' && fileType === 'Policy') return 'AMERICO_POLICY'
  if (carrierCode === 'ETHOS' && fileType === 'Policy') return 'ETHOS_POLICY'
  return null
}

export interface UploadParams {
  agencyCarrierId: string
  agencyName: string
  carrierName: string
  carrierCode: string
  file: File
  fileType: FileKind
  /**
   * Optional business date for backdated uploads (YYYY-MM-DD), typically used
   * for commission statements posted on a later day.
   */
  uploadDateYmd?: string
}

export type ExecuteUploadSuccess = {
  success: true
  count: number
  fileId: string
  carrierCode: string
  fileType: FileKind
  /** Present when commission rows are held until Commission Report dialog Save. */
  pendingRows?: PendingRowsPayload
}

export async function executeUpload(
  params: UploadParams
): Promise<ExecuteUploadSuccess | { success: false; error: string }> {
  const { agencyCarrierId, agencyName, carrierName, carrierCode, file, fileType, uploadDateYmd } = params

  // Fail before any storage object / files row is created for combinations with no table.
  try {
    resolveTargetTable(carrierCode, fileType)
  } catch {
    return {
      success: false,
      error: `${carrierName} ${fileType.toLowerCase()} files are not supported yet. Nothing was uploaded.`,
    }
  }

  const sanitizedFilename = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
  const filePath = `${agencyName}/${carrierName}/${fileType}/${sanitizedFilename}`

  const { error: storageError } = await supabase.storage
    .from('uic-documents')
    .upload(filePath, file, { upsert: true })
  if (storageError) return { success: false, error: storageError.message }

  const sourceFormat = resolveSourceFormat(carrierCode, fileType)
  const createdAtOverride =
    uploadDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(uploadDateYmd)
      ? new Date(`${uploadDateYmd}T12:00:00`).toISOString()
      : undefined
  const { data: { user: uploader } } = await supabase.auth.getUser()
  const { data: fileRow, error: fileError } = await supabase
    .from('files')
    .insert({
      agency_carrier_id: agencyCarrierId,
      file_type: fileType,
      original_filename: file.name,
      storage_path: filePath,
      source_format: sourceFormat,
      uploaded_by_user_id: uploader?.id ?? null,
      uploaded_by_email: uploader?.email ?? null,
      ...(createdAtOverride ? { created_at: createdAtOverride } : {}),
    })
    .select()
    .single()

  if (fileError || !fileRow) return { success: false, error: fileError?.message || 'Failed to create file record' }

  const fileNameLower = file.name.toLowerCase()
  const isRNAPolicyExcel = carrierCode === 'RNA' && fileType === 'Policy' && (fileNameLower.endsWith('.xlsx') || fileNameLower.endsWith('.xls'))
  const isRNACommissionCSV = carrierCode === 'RNA' && fileType === 'Commission' && fileNameLower.endsWith('.csv')
  const isRNACommissionExcel = carrierCode === 'RNA' && fileType === 'Commission' && (fileNameLower.endsWith('.xlsx') || fileNameLower.endsWith('.xls'))
  const isCorebridgeCommissionPdf = carrierCode === 'COREBRIDGE' && fileType === 'Commission' && fileNameLower.endsWith('.pdf')
  const isSentinelCommissionPdf = carrierCode === 'SENTINEL' && fileType === 'Commission' && fileNameLower.endsWith('.pdf')
  const isAmericoCommissionPdf = carrierCode === 'AMERICO' && fileType === 'Commission' && fileNameLower.endsWith('.pdf')

  console.log('[Upload Logic] Parsing file:', {
    fileName: file.name,
    carrierCode,
    fileType,
    isRNAPolicyExcel,
    isRNACommissionCSV,
    isRNACommissionExcel,
    isCorebridgeCommissionPdf,
    isSentinelCommissionPdf,
    isAmericoCommissionPdf,
  })

  // Corebridge, Sentinel, and Americo commission PDFs are parsed server-side by
  // dedicated API routes. Rows are returned without inserting until Commission
  // Report Save (same as CSV commission defer).
  if (isCorebridgeCommissionPdf || isSentinelCommissionPdf || isAmericoCommissionPdf) {
    const url = isCorebridgeCommissionPdf
      ? '/api/corebridge/commission-from-pdf'
      : isSentinelCommissionPdf
        ? '/api/sentinel/commission-from-pdf'
        : '/api/americo/commission-from-pdf'

    const targetTable = isCorebridgeCommissionPdf
      ? 'corebridge_commissions'
      : isSentinelCommissionPdf
        ? 'sentinel_commissions'
        : 'americo_commissions'

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileId: fileRow.id,
        agencyCarrierId,
        carrierCode,
        storagePath: filePath,
        deferWrite: true,
      }),
    })

    if (!resp.ok) {
      const msg = await resp.text()
      return {
        success: false,
        error:
          msg ||
          (isCorebridgeCommissionPdf
            ? 'Failed to parse Corebridge commission PDF.'
            : isSentinelCommissionPdf
              ? 'Failed to parse Sentinel commission PDF.'
              : 'Failed to parse Americo commission PDF.'),
      }
    }

    const json = (await resp.json()) as {
      rows?: Record<string, unknown>[]
      rowsInserted?: number
    }
    const rows = Array.isArray(json.rows) ? json.rows : []
    const count = rows.length

    await supabase
      .from('files')
      .update({ records_processed: count, updated_at: new Date().toISOString() })
      .eq('id', fileRow.id)

    if (count > 0) {
      return {
        success: true,
        count,
        fileId: fileRow.id,
        carrierCode,
        fileType,
        pendingRows: {
          fileId: fileRow.id,
          targetTable,
          rows,
        } satisfies PendingRowsPayload,
      }
    }

    return { success: true, count: 0, fileId: fileRow.id, carrierCode, fileType }
  }

  const parseResult = isRNAPolicyExcel
    ? (await parseRNAExcel(file) as { records: ParsedRecord[]; totalRecords: number })
    : isRNACommissionCSV
      ? (await parseRNACommissionCSV(file) as { records: ParsedRecord[]; totalRecords: number })
      : isRNACommissionExcel
        ? (await parseRNACommissionExcel(file) as { records: ParsedRecord[]; totalRecords: number })
      : (await parseFile(file) as { records: ParsedRecord[]; totalRecords: number })
  
  console.log('[Upload Logic] Parse result:', {
    recordCount: parseResult.records.length,
    totalRecords: parseResult.totalRecords,
  })
  
  if (!parseResult.records.length) {
    // RNA commission files can contain only "Earned Commission Statement" sections.
    // In that case there are intentionally no tracked commission rows (no ADVANCE section).
    if (carrierCode === 'RNA' && fileType === 'Commission') {
      return { success: true, count: 0, fileId: fileRow.id, carrierCode, fileType }
    }
    return { success: false, error: 'No records found in the file.' }
  }

  const targetTable = resolveTargetTable(carrierCode, fileType)
  let rows: any[] = []

  if (carrierCode === 'AMAM' && fileType === 'Policy') rows = buildAmamPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AMAM' && fileType === 'Commission') rows = buildAmamCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AETNA' && fileType === 'Policy') rows = buildAetnaPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AETNA' && fileType === 'Commission') rows = buildAetnaCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'TRANSAMERICA' && fileType === 'Policy') rows = buildTransamericaPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'TRANSAMERICA' && fileType === 'Commission') rows = buildTransamericaCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'MOH' && fileType === 'Policy') rows = buildMohPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'MOH' && fileType === 'Commission') rows = buildMohCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'COREBRIDGE' && fileType === 'Policy') rows = buildCorebridgePolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'LIBERTY' && fileType === 'Policy') rows = buildLibertyPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'RNA' && fileType === 'Policy') rows = buildRNAPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'RNA' && fileType === 'Commission') rows = buildRNACommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AFLAC' && fileType === 'Policy') rows = buildAflacPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AFLAC' && fileType === 'Commission') rows = buildAflacCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AHL' && fileType === 'Policy') rows = buildAflacPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name).map(r => ({ ...r, source_format: 'AHL_POLICY' }))
  else if (carrierCode === 'AHL' && fileType === 'Commission') rows = buildAflacCommissionRows(parseResult.records, agencyCarrierId, fileRow.id, file.name).map(r => ({ ...r, source_format: 'AHL_COMMISSION' }))
  else if (carrierCode === 'SENTINEL' && fileType === 'Policy') rows = buildSentinelPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'AMERICO' && fileType === 'Policy') rows = buildAmericoPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)
  else if (carrierCode === 'ETHOS' && fileType === 'Policy') rows = buildEthosPolicyRows(parseResult.records, agencyCarrierId, fileRow.id, file.name)

  // For backdated commission uploads, tag rows that support statement_date.
  if (fileType === 'Commission' && uploadDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(uploadDateYmd)) {
    rows = rows.map((row) => {
      if (Object.prototype.hasOwnProperty.call(row, 'statement_date')) {
        return { ...row, statement_date: row.statement_date ?? uploadDateYmd }
      }
      return row
    })
  }

  if (!rows.length) return { success: false, error: 'File parsed but no mappable records were found.' }

  // AMAM commission: keep parsed rows in memory until Commission Report dialog Save
  // (avoids duplicate_tracker warnings and ensures statement date comes only from the dialog).
  if (
    shouldDeferCommissionRowsToDialog(carrierCode, fileType) &&
    String(targetTable).endsWith('_commissions')
  ) {
    await supabase
      .from('files')
      .update({ records_processed: parseResult.records.length, updated_at: new Date().toISOString() })
      .eq('id', fileRow.id)

    return {
      success: true,
      count: parseResult.records.length,
      fileId: fileRow.id,
      carrierCode,
      fileType,
      pendingRows: {
        fileId: fileRow.id,
        targetTable,
        rows,
      } satisfies PendingRowsPayload,
    }
  }

  const BATCH_SIZE = 500
  const isPolicyTable =
    targetTable === 'aetna_policies' ||
    targetTable === 'amam_policies' ||
    targetTable === 'transamerica_policies' ||
    targetTable === 'moh_policies' ||
    targetTable === 'corebridge_policies' ||
    targetTable === 'liberty_policies' ||
    targetTable === 'rna_policies' ||
    targetTable === 'aflac_policies' ||
    targetTable === 'sentinel_policies' ||
    targetTable === 'ahl_policies' ||
    targetTable === 'americo_policies' ||
    targetTable === 'ethos_policies'
  const isCommissionTable =
    targetTable === 'aetna_commissions' ||
    targetTable === 'amam_commissions' ||
    targetTable === 'transamerica_commissions' ||
    targetTable === 'moh_commissions' ||
    targetTable === 'corebridge_commissions' ||
    targetTable === 'liberty_commissions' ||
    targetTable === 'rna_commissions' ||
    targetTable === 'aflac_commissions' ||
    targetTable === 'sentinel_commissions' ||
    targetTable === 'ahl_commissions'
  const now = new Date().toISOString()
  const isMissingOnConflictConstraintError = (err: any): boolean => {
    const msg = String(err?.message || err?.details || err || '').toLowerCase()
    return msg.includes('no unique or exclusion constraint matching the on conflict specification')
  }

  // For commission tables we want one row per statement line (per file),
  // not one row per policy. Before inserting the parsed rows for this file,
  // clear any existing commission rows for the same file_id so re-uploads
  // fully replace the prior contents.
  if (isCommissionTable) {
    const { error: deleteError } = await supabase
      .from(targetTable)
      .delete()
      .eq('agency_carrier_id', agencyCarrierId)
      .eq('file_id', fileRow.id)

    if (deleteError) {
      console.error('[Upload Logic] Failed to clear existing commission rows for file before insert:', {
        targetTable,
        fileId: fileRow.id,
        agencyCarrierId,
        error: deleteError,
      })
      return { success: false, error: deleteError.message || 'Failed to reset existing commission rows for this file.' }
    }
  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    let chunk = rows.slice(i, i + BATCH_SIZE).map(row => ({ ...row, updated_at: now }))

    // For both policy and commission tables, use upsert to update existing records.
    // Never send id or created_at so we don't overwrite "first added" and conflict is on the unique constraint.
    if (isPolicyTable || isCommissionTable) {
      chunk.forEach(row => {
        delete (row as any).id
        delete (row as any).created_at
      })
    }

    // Policy tables: still deduplicate per chunk to avoid 'cannot affect row a second time'.
    // Commission tables: we want EVERY record to be processed so version_history captures all
    // statement lines; duplicates are handled by sequential upserts below.
    if (isPolicyTable) {
      const seen = new Map<string, any>()
      const deduplicatedChunk: any[] = []

      for (const row of chunk) {
        const key = `${row.agency_carrier_id}::${row.policy_number}`
        if (seen.has(key)) {
          const existingIndex = deduplicatedChunk.findIndex(
            r => `${r.agency_carrier_id}::${r.policy_number}` === key
          )
          if (existingIndex >= 0) {
            deduplicatedChunk[existingIndex] = row
          }
        } else {
          seen.set(key, row)
          deduplicatedChunk.push(row)
        }
      }

      if (deduplicatedChunk.length !== chunk.length) {
        console.log(
          `[Upload Logic] Deduplicated policy chunk ${i / BATCH_SIZE + 1}: ${chunk.length} -> ${deduplicatedChunk.length} rows (removed ${
            chunk.length - deduplicatedChunk.length
          } duplicates)`
        )
      }

      chunk = deduplicatedChunk
    }

    const query = supabase.from(targetTable)
    let error: any = null
    let result: any = null
    
    try {
      if (isPolicyTable) {
        // Policy tables: upsert on (agency_carrier_id, policy_number)
        let response = await query.upsert(chunk, { 
          onConflict: 'agency_carrier_id,policy_number', 
          ignoreDuplicates: false 
        })
        // Fallback for tables missing the expected unique constraint.
        // Replace by key via delete+insert so uploads still succeed.
        if (response.error && isMissingOnConflictConstraintError(response.error)) {
          console.warn('[Upload Logic] Missing ON CONFLICT constraint, using delete+insert fallback', {
            targetTable,
            chunkSize: chunk.length,
          })

          for (const row of chunk) {
            const delResponse = await query
              .delete()
              .eq('agency_carrier_id', row.agency_carrier_id)
              .eq('policy_number', row.policy_number)
            if (delResponse.error) {
              response = { error: delResponse.error } as any
              break
            }
          }

          if (!response.error) {
            response = await query.insert(chunk)
          }
        }
        error = response.error
        result = response
      } else if (isCommissionTable) {
        // Commission tables: append all rows for this file (one row per
        // statement line). We already cleared existing rows for this file
        // above, so a simple insert is sufficient and preserves multiple
        // transactions per policy.
        const response = await query.insert(chunk)
        error = response.error
        result = response
      } else {
        // Other tables: insert (no unique constraint)
        const response = await query.insert(chunk)
        error = response.error
        result = response
      }
    } catch (err: any) {
      console.error('[Upload Logic] Exception during database write:', err)
      error = err
    }
    
    if (error) {
      // Extract error message from various possible formats
      let errorMessage = 'Unknown database error'
      
      // Handle Supabase PostgREST error codes
      if (error?.code === '23505') {
        errorMessage = `Unique constraint violation: A record with this policy number already exists. ${error?.details || ''} ${error?.hint ? `Hint: ${error.hint}` : ''}`
      } else if (error?.code === 'PGRST204') {
        errorMessage = `Column not found: ${error?.message || 'The specified column does not exist in the table schema'}`
      } else if (error?.code === 'PGRST116') {
        errorMessage = 'No rows found'
      } else if (error?.code === '23503') {
        errorMessage = `Foreign key violation: ${error?.details || 'Referenced record does not exist'}`
      } else if (error?.code === '42P01') {
        errorMessage = `Table not found: ${targetTable}. Please ensure the table exists.`
      } else if (error?.code === '42703') {
        errorMessage = `Column not found: ${error?.message || 'One or more columns specified do not exist'}`
      } else if (typeof error === 'string') {
        errorMessage = error
      } else if (error?.message) {
        errorMessage = error.message
      } else if (error?.details) {
        errorMessage = error.details
      } else if (error?.hint) {
        errorMessage = `Database error: ${error.hint}`
      } else if (error?.code) {
        errorMessage = `Database error (code: ${error.code})`
      } else {
        // Try to stringify the error object with all properties
        try {
          // Get all enumerable properties
          const errorProps: Record<string, any> = {}
          for (const key in error) {
            if (error.hasOwnProperty(key)) {
              errorProps[key] = (error as any)[key]
            }
          }
          
          const errorStr = Object.keys(errorProps).length > 0 
            ? JSON.stringify(errorProps, null, 2)
            : String(error)
          
          if (errorStr && errorStr !== '{}' && errorStr !== '[object Object]') {
            errorMessage = `Database error: ${errorStr}`
          } else {
            errorMessage = `Database write failed. Table: ${targetTable}, Operation: ${isPolicyTable ? 'upsert (policy)' : 'insert'}. Check browser console for full error details.`
          }
        } catch (_) {
          errorMessage = `Database write failed. Table: ${targetTable}. Check browser console for details.`
        }
      }
      
      console.error('[Upload Logic] Chunk write error:', {
        error,
        errorObject: error,
        errorType: typeof error,
        errorKeys: error && typeof error === 'object' ? Object.keys(error) : [],
        errorMessage,
        targetTable,
        chunkSize: chunk.length,
        chunkIndex: i,
        totalChunks: Math.ceil(rows.length / BATCH_SIZE),
        isPolicyTable,
        isCommissionTable,
        onConflict: isPolicyTable ? 'agency_carrier_id,policy_number' : 'none',
        firstRowSample: chunk[0] ? {
          agency_carrier_id: chunk[0].agency_carrier_id,
          policy_number: chunk[0].policy_number,
          hasId: 'id' in chunk[0],
          hasCreatedAt: 'created_at' in chunk[0],
        } : null,
      })
      
      return { success: false, error: errorMessage }
    }
  }

  await supabase
    .from('files')
    .update({ records_processed: parseResult.records.length, updated_at: new Date().toISOString() })
    .eq('id', fileRow.id)

  console.log('[Upload Logic] Upload complete:', {
    fileId: fileRow.id,
    recordCount: parseResult.records.length,
    carrierCode,
    fileType,
  })

  return { 
    success: true, 
    count: parseResult.records.length,
    fileId: fileRow.id, // Return file ID for deal tracker processing
    carrierCode,
    fileType,
  }
}
