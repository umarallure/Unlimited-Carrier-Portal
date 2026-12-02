import { supabase } from './supabaseClient'
import type { DealTrackerPreviewEntry } from './dealTracker'
import {
  bulkFetchStatusMappings,
  bulkFetchGhlStageMappings,
  fetchAllPaginated,
  statusFromDealValue,
  getChangedFieldsAndPrevious,
  financialsUnchanged,
  carrierStatusUnchanged,
  resolvePolicyStatusFromCarrierMapping,
} from './dealTracker'
import { resolveGhlStage, mergeEffectiveDateWithPendingRoll } from './ghlStageResolver'
import { effectiveDateForThreeMonthRuleFromPreview } from './calendarDate'

/** Number of payments per year for each Ethos "Premium Mode". */
const PAYMENTS_PER_YEAR: Record<string, number> = {
  MONTHLY: 12,
  QUARTERLY: 4,
  SEMI_ANNUAL: 2,
  SEMIANNUAL: 2,
  SEMI_ANNUALLY: 2,
  ANNUAL: 1,
  ANNUALLY: 1,
}

/** Convert the exported premium (per premium mode) to a monthly figure. Unknown mode: returned as is. */
export function ethosMonthlyPremium(premium: number | null | undefined, mode: string | null | undefined): number | null {
  if (premium == null || Number.isNaN(Number(premium))) return null
  const key = String(mode ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  const perYear = PAYMENTS_PER_YEAR[key]
  if (!perYear || perYear === 12) return Math.round(Number(premium) * 100) / 100
  return Math.round(((Number(premium) * perYear) / 12) * 100) / 100
}

/**
 * Process Ethos policy files and create deal tracker entries.
 *
 * Policy-only flow. There is deliberately no Daily Deal Flow lookup: Ethos masks insured
 * names to "First L", so fuzzy name matching could attribute a deal to the wrong call
 * center. Existing call_center / phone_number on a tracker row are preserved.
 */
export async function processEthosFilesForDealTracker(
  agencyCarrierId: string,
  fileId: string
): Promise<DealTrackerPreviewEntry[]> {
  const { data: agencyCarrier, error: acError } = await supabase
    .from('agency_carriers')
    .select(`
      id,
      carrier_id,
      carriers (
        id,
        name,
        code
      )
    `)
    .eq('id', agencyCarrierId)
    .single()

  if (acError || !agencyCarrier) {
    throw new Error(`Failed to fetch agency_carrier: ${acError?.message}`)
  }

  const carrier = agencyCarrier.carriers as any
  const carrierName = carrier.name || 'Ethos'
  const carrierCode = carrier.code || 'ETHOS'
  const carrierId = carrier.id

  let policies: any[]
  try {
    policies = await fetchAllPaginated(() =>
      supabase
        .from('ethos_policies')
        .select('*')
        .eq('agency_carrier_id', agencyCarrierId)
        .eq('file_id', fileId)
        .order('id', { ascending: true })
    )
  } catch (policiesError: any) {
    throw new Error(`Failed to fetch policies: ${policiesError?.message}`)
  }

  if (!policies || policies.length === 0) {
    console.warn('[Deal Tracker] No Ethos policies found for file_id:', fileId)
    return []
  }

  const policyNumbers = policies.map(p => p.policy_number as string)

  let existingEntries: any[] = []
  try {
    existingEntries = await fetchAllPaginated(() =>
      supabase
        .from('deal_tracker')
        .select('*')
        .eq('agency_carrier_id', agencyCarrierId)
        .in('policy_number', policyNumbers)
        .order('id', { ascending: true })
    )
  } catch (existingError: any) {
    console.warn('[Deal Tracker] Failed to fetch existing Ethos deal_tracker entries:', (existingError as Error)?.message)
  }

  const existingMap = new Map<string, any>()
  existingEntries.forEach((entry: any) => existingMap.set(entry.policy_number, entry))

  const statusMappingMap = await bulkFetchStatusMappings(carrierId, carrierCode)
  const ghlStageMappingMap = await bulkFetchGhlStageMappings(carrierId, carrierCode)

  const previewEntries: DealTrackerPreviewEntry[] = []

  for (const policy of policies) {
    const existing = existingMap.get(policy.policy_number)
    const insuredName = (policy.insured_name ?? '').trim()
    const originalStatus: string | null = policy.status || null

    // A policy upload never derives financials; keep whatever the commission flow wrote.
    const dealValue: number | null =
      existing?.deal_value != null
        ? (typeof existing.deal_value === 'string' ? parseFloat(existing.deal_value) : existing.deal_value)
        : null
    const ccValue: number | null =
      dealValue != null && existing?.cc_value != null
        ? (typeof existing.cc_value === 'string' ? parseFloat(existing.cc_value) : existing.cc_value)
        : null

    const dealCreationDate: string | null =
      policy.created_date || policy.submission_date || null
    const policyEffective: string | null = policy.effective_date || policy.policy_effective_date || null

    const effectiveDate = mergeEffectiveDateWithPendingRoll(
      originalStatus,
      existing?.policy_status ?? null,
      existing?.effective_date,
      null,
      policyEffective,
    )

    const statusUnchanged = existing && carrierStatusUnchanged(existing, originalStatus)
    const policyStatusResolved = resolvePolicyStatusFromCarrierMapping(
      statusMappingMap,
      originalStatus,
      !!statusUnchanged,
      existing?.policy_status
    )

    const mappedGhlStage = resolveGhlStage({
      carrierStatus: originalStatus,
      allMappings: ghlStageMappingMap,
      effectiveDate,
      effectiveDateForThreeMonthRule: effectiveDateForThreeMonthRuleFromPreview(existing, effectiveDate),
      dealCreationDate: existing?.deal_creation_date ?? dealCreationDate,
      dealValue,
      commissionType: null,
      existingGhlStage: existing?.ghl_stage ?? null,
      carrierCode,
    })

    const entry: DealTrackerPreviewEntry = {
      agency_carrier_id: agencyCarrierId,
      name: insuredName || null,
      tasks: null,
      ghl_name: existing?.ghl_name ?? null,
      ghl_stage: mappedGhlStage,
      policy_status: policyStatusResolved,
      deal_creation_date: existing?.deal_creation_date ?? dealCreationDate,
      policy_number: policy.policy_number,
      carrier: carrierName,
      carrier_id: carrier.id,
      deal_value: dealValue,
      cc_value: ccValue,
      notes: existing?.notes ?? null,
      status: (existing && financialsUnchanged(existing, dealValue, null)) ? (existing.status ?? statusFromDealValue(dealValue)) : statusFromDealValue(dealValue),
      last_updated: new Date().toISOString(),
      sales_agent: policy.agent_name ?? null,
      writing_number: policy.agent_npn ?? null,
      commission_type: null,
      effective_date: effectiveDate,
      call_center: existing?.call_center ?? null,
      phone_number: existing?.phone_number ?? null,
      cc_pmt_ws: null,
      cc_cb_ws: null,
      carrier_status: originalStatus,
      policy_type: policy.product_name ?? policy.product ?? null,
      face_amount: policy.coverage ?? null,
      monthly_premium: ethosMonthlyPremium(policy.premium, policy.premium_mode),
      daily_deal_flow_fetched: !!(existing?.call_center || existing?.phone_number),
      daily_deal_flow_fetched_at: existing?.daily_deal_flow_fetched_at ?? null,
      source_policy_table: 'ethos_policies',
      source_policy_id: policy.id,
      source_commission_table: null,
      source_commission_id: null,
      isNew: !existing,
      isUpdated: !!existing,
    } as DealTrackerPreviewEntry
    if (existing) {
      const { changedFields, previousValues } = getChangedFieldsAndPrevious(
        existing as unknown as Record<string, unknown>,
        entry as unknown as Record<string, unknown>
      )
      entry.changedFields = changedFields
      entry.previousValues = previousValues
    }
    previewEntries.push(entry)
  }

  console.log('[Deal Tracker] Ethos policy processing complete. Total entries:', previewEntries.length)
  return previewEntries
}
