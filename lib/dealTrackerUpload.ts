/**
 * Deal Tracker Upload Integration
 * Integrates deal tracker processing into the upload flow
 */

import {
  processAetnaFilesForDealTracker,
  processAetnaCommissionsForDealTracker,
  processAmamFilesForDealTracker,
  processAmamCommissionsForDealTracker,
  processAmamFilesForDealTrackerFromRows,
  processAmamCommissionsForDealTrackerFromRows,
  saveDealTrackerEntries,
  isInvalidGhlStageForSave,
  type DealTrackerPreviewEntry,
} from './dealTracker'
import {
  processMohFilesForDealTracker,
  processMohCommissionsForDealTracker,
} from './dealTracker.moh'
import {
  processRNAFilesForDealTracker,
  processRNACommissionsForDealTracker,
} from './dealTracker.rna'
import { processTransamericaFilesForDealTracker, processTransamericaCommissionsForDealTracker } from './dealTracker.transamerica'
import { processLibertyFilesForDealTracker } from './dealTracker.liberty'
import { processCorebridgeCommissionsForDealTracker, processCorebridgeFilesForDealTracker } from './dealTracker.corebridge'
import { processSentinelFilesForDealTracker, processSentinelCommissionsForDealTracker } from './dealTracker.sentinel'
import { processAflacFilesForDealTracker, processAflacCommissionsForDealTracker } from './dealTracker.aflac'
import { processAhlFilesForDealTracker, processAhlCommissionsForDealTracker } from './dealTracker.ahl'
import { processAmericoFilesForDealTracker, processAmericoCommissionsForDealTracker } from './dealTracker.americo'
import { processEthosFilesForDealTracker } from './dealTracker.ethos'
import { supabase } from './supabaseClient'
import { fetchExceptionIndex, partitionByException } from './policyExceptions'
import { mapWithConcurrency } from './concurrency'

/** In-memory commission/policy rows + target table + file id when DB insert is deferred until Commission Report Save. */
export interface PendingRowsPayload {
  fileId: string
  targetTable: string
  rows: Record<string, unknown>[]
}

export interface DealTrackerUploadResult {
  success: boolean
  previewEntries?: DealTrackerPreviewEntry[]
  error?: string
}

/**
 * Process deal tracker entries after Aetna or AMAM file upload
 * Returns preview entries for user verification.
 * When pendingRows is provided (deferred write), builds preview from in-memory rows instead of DB.
 */
export async function processDealTrackerAfterUpload(
  agencyCarrierId: string,
  fileId: string,
  carrierCode: string,
  fileType?: 'Policy' | 'Commission',
  pendingRows?: PendingRowsPayload
): Promise<DealTrackerUploadResult> {
  console.log('[Deal Tracker] processDealTrackerAfterUpload called', {
    agencyCarrierId,
    fileId,
    carrierCode,
    fileType,
    hasPendingRows: !!pendingRows,
  })

  const upperCode = (carrierCode || '').toUpperCase()
  const isAetna = upperCode === 'AETNA'
  const isAmam = upperCode === 'AMAM'
  const isMoh = upperCode === 'MOH'
  const isRNA = upperCode === 'RNA'
  const isTransamerica = upperCode === 'TRANSAMERICA'
  const isLiberty = upperCode === 'LIBERTY'
  const isCorebridge = upperCode === 'COREBRIDGE'
  const isAflac = upperCode === 'AFLAC'
  const isSentinel = upperCode === 'SENTINEL'
  const isAhl = upperCode === 'AHL'
  const isAmerico = upperCode === 'AMERICO'
  const isEthos = upperCode === 'ETHOS'
  if (!isAetna && !isAmam && !isMoh && !isRNA && !isTransamerica && !isLiberty && !isCorebridge && !isAflac && !isSentinel && !isAhl && !isAmerico && !isEthos) {
    console.log('[Deal Tracker] Skipping - carrier not supported for deal tracker:', carrierCode)
    return { success: true }
  }

  if (fileType !== 'Policy' && fileType !== 'Commission') {
    return { success: true }
  }

  try {
    let previewEntries: DealTrackerPreviewEntry[] = []

    if (isAetna) {
      if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing Aetna commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processAetnaCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processAetnaCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      } else {
        console.log('[Deal Tracker] Processing Aetna policy file for deal tracker...')
        previewEntries = await processAetnaFilesForDealTracker(agencyCarrierId, fileId)
      }
    } else if (isAmam) {
      if (pendingRows?.rows?.length) {
        if (fileType === 'Commission') {
          console.log('[Deal Tracker] Processing AMAM commission from pending rows (deferred write)...')
          previewEntries = await processAmamCommissionsForDealTrackerFromRows(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          console.log('[Deal Tracker] Processing AMAM policy from pending rows (deferred write)...')
          previewEntries = await processAmamFilesForDealTrackerFromRows(agencyCarrierId, fileId, pendingRows.rows)
        }
      } else {
        if (fileType === 'Commission') {
          console.log('[Deal Tracker] Processing AMAM commission file for deal tracker...')
          previewEntries = await processAmamCommissionsForDealTracker(agencyCarrierId, fileId)
        } else {
          console.log('[Deal Tracker] Processing AMAM policy file for deal tracker...')
          previewEntries = await processAmamFilesForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isMoh) {
      if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing MOH commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processMohCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processMohCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      } else {
        console.log('[Deal Tracker] Processing MOH policy file for deal tracker...')
        previewEntries = await processMohFilesForDealTracker(agencyCarrierId, fileId)
      }
    } else if (isRNA) {
      if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing RNA commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processRNACommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processRNACommissionsForDealTracker(agencyCarrierId, fileId)
        }
      } else {
        console.log('[Deal Tracker] Processing RNA policy file for deal tracker...')
        previewEntries = await processRNAFilesForDealTracker(agencyCarrierId, fileId)
      }
    } else if (isTransamerica) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Transamerica policy file for deal tracker...')
        previewEntries = await processTransamericaFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing Transamerica commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processTransamericaCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processTransamericaCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isLiberty) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Liberty policy file for deal tracker...')
        previewEntries = await processLibertyFilesForDealTracker(agencyCarrierId, fileId)
      }
    } else if (isCorebridge) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Corebridge policy file for deal tracker...')
        previewEntries = await processCorebridgeFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing Corebridge commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processCorebridgeCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processCorebridgeCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isAflac) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing AFLAC policy file for deal tracker...')
        previewEntries = await processAflacFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing AFLAC commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processAflacCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processAflacCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isSentinel) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Sentinel policy file for deal tracker...')
        previewEntries = await processSentinelFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing Sentinel commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processSentinelCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processSentinelCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isAhl) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing AHL policy file for deal tracker...')
        previewEntries = await processAhlFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing AHL commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processAhlCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processAhlCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    } else if (isEthos) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Ethos policy file for deal tracker...')
        previewEntries = await processEthosFilesForDealTracker(agencyCarrierId, fileId)
      }
    } else if (isAmerico) {
      if (fileType === 'Policy') {
        console.log('[Deal Tracker] Processing Americo policy file for deal tracker...')
        previewEntries = await processAmericoFilesForDealTracker(agencyCarrierId, fileId)
      } else if (fileType === 'Commission') {
        console.log('[Deal Tracker] Processing Americo commission file for deal tracker...')
        if (pendingRows?.rows?.length) {
          previewEntries = await processAmericoCommissionsForDealTracker(agencyCarrierId, fileId, pendingRows.rows)
        } else {
          previewEntries = await processAmericoCommissionsForDealTracker(agencyCarrierId, fileId)
        }
      }
    }

    console.log('[Deal Tracker] Processing complete', {
      entryCount: previewEntries.length,
      previewEntries: previewEntries.slice(0, 3), // Log first 3 entries
    })

    return {
      success: true,
      previewEntries,
    }
  } catch (error: any) {
    console.error('[Deal Tracker] Error processing deal tracker:', error)
    console.error('[Deal Tracker] Error stack:', error.stack)
    return {
      success: false,
      error: error.message || 'Failed to process deal tracker entries',
    }
  }
}

export interface SaveDealTrackerAfterConfirmationOptions {
  pendingRows?: PendingRowsPayload
  onProgress?: (message: string) => void
  /**
   * Persist deal_tracker only (used when user clicks Next before the Commission Report step).
   * Skips inserting deferred commission/policy rows and skips commission_tracker sync — those run on full confirm after Commission Report Save.
   */
  dealTrackerOnly?: boolean
  /** File that triggered this save; stamped onto every deal_tracker row for version_history attribution. */
  triggerFileId?: string | null
}

async function syncEditedEntriesToCommissionTracker(
  entries: DealTrackerPreviewEntry[],
  onProgress?: (message: string) => void,
): Promise<void> {
  const now = new Date().toISOString()
  const editable = entries.filter(
    (e) => e.source_commission_table && e.source_commission_id,
  )
  if (!editable.length) return
  onProgress?.(`Checking ${editable.length.toLocaleString()} linked commission rows for edits...`)

  // Current commission_tracker values for every linked row, fetched in small
  // batches (one .in() per batch keeps the URL short). Only rows whose metadata
  // actually differs get written — a policy-file save usually changes none.
  const CHUNK_SIZE = 200
  const currentByKey = new Map<string, Array<Record<string, unknown>>>()
  const idsByTable = new Map<string, string[]>()
  for (const e of editable) {
    const table = String(e.source_commission_table)
    const list = idsByTable.get(table) ?? []
    list.push(String(e.source_commission_id))
    idsByTable.set(table, list)
  }
  for (const [table, idsAll] of idsByTable) {
    const ids = Array.from(new Set(idsAll))
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const { data, error } = await supabase
        .from('commission_tracker')
        .select('source_row_id, policy_number, carrier, name, sales_agent, date')
        .eq('source_table', table)
        .in('source_row_id', ids.slice(i, i + CHUNK_SIZE))
      if (error) {
        throw new Error(`Failed to load commission_tracker rows for ${table}: ${error.message}`)
      }
      for (const row of data ?? []) {
        const key = `${table}\0${row.source_row_id}`
        const list = currentByKey.get(key) ?? []
        list.push(row)
        currentByKey.set(key, list)
      }
    }
  }

  const same = (a: unknown, b: unknown) => String(a ?? '').trim() === String(b ?? '').trim()
  const pending: Array<{ entry: DealTrackerPreviewEntry; sourceTable: string; sourceRowId: string; payload: Record<string, unknown> }> = []
  for (const entry of editable) {
    const sourceTable = String(entry.source_commission_table)
    const sourceRowId = String(entry.source_commission_id)
    const current = currentByKey.get(`${sourceTable}\0${sourceRowId}`)
    // No commission_tracker row for this source: the update would match nothing.
    if (!current?.length) continue
    // Keep financial transaction amounts in commission_tracker sourced from
    // carrier commission tables only. deal_tracker values are policy-level
    // aggregates and can otherwise duplicate advance on chargeback rows.
    const payload: Record<string, unknown> = {
      policy_number: entry.policy_number,
      carrier: entry.carrier,
      name: entry.name ?? null,
      sales_agent: entry.sales_agent ?? null,
    }
    if (entry.commission_date && String(entry.commission_date).trim() !== '') {
      payload.date = String(entry.commission_date).trim()
    }
    const changed = current.some((row) =>
      Object.entries(payload).some(([field, value]) => !same(row[field], value)),
    )
    if (!changed) continue
    pending.push({ entry, sourceTable, sourceRowId, payload: { ...payload, updated_at: now } })
  }

  if (!pending.length) {
    onProgress?.('Commission tracker already up to date — no edits to sync.')
    return
  }

  onProgress?.(`Syncing ${pending.length.toLocaleString()} edited commission rows to commission tracker...`)
  let done = 0
  await mapWithConcurrency(pending, 10, async ({ entry, sourceTable, sourceRowId, payload }) => {
    const { error } = await supabase
      .from('commission_tracker')
      .update(payload)
      .eq('source_table', sourceTable)
      .eq('source_row_id', sourceRowId)
    if (error) {
      throw new Error(`Failed to sync commission_tracker for ${entry.policy_number}: ${error.message}`)
    }
    done++
    if (done % 100 === 0 || done === pending.length) {
      onProgress?.(`Synced ${done.toLocaleString()}/${pending.length.toLocaleString()} commission rows`)
    }
  })
}

/**
 * Save deal tracker entries after user confirmation.
 * If options.pendingRows is provided, writes policy/commission rows to DB first, then saves deal_tracker with resolved source ids.
 */
/**
 * Push ghl_stage → leads.stage_id for every saved row, in one batched server call.
 * Best-effort: never blocks or fails the deal_tracker save. The server matches each
 * policy_number to its lead (via tracking_id) and applies the ghl_stage as the stage.
 */
async function syncLeadStagesForSavedEntries(
  entries: DealTrackerPreviewEntry[],
  onProgress?: (message: string) => void,
): Promise<void> {
  try {
    const seen = new Set<string>()
    const updates: { policyNumber: string; ghlStage: string }[] = []
    for (const e of entries) {
      const policyNumber = String(e.policy_number ?? '').trim()
      const ghlStage = String(e.ghl_stage ?? '').trim()
      if (!policyNumber || !ghlStage || isInvalidGhlStageForSave(ghlStage)) continue
      if (seen.has(policyNumber)) continue
      seen.add(policyNumber)
      updates.push({ policyNumber, ghlStage })
    }
    if (updates.length === 0) return
    onProgress?.(`Updating CRM lead stages for ${updates.length.toLocaleString()} policies...`)
    const res = await fetch('/api/deal-tracker/sync-lead-stages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      console.error('[deal-tracker] lead stage sync failed:', data?.error || res.statusText)
      onProgress?.('CRM lead stage sync failed — deal tracker is saved; see console for details.')
      return
    }
    onProgress?.(
      `CRM lead stages synced: ${Number(data?.updated ?? 0).toLocaleString()} updated, ` +
      `${Number(data?.synced ?? 0).toLocaleString()} matched, ` +
      `${Array.isArray(data?.unmatched) ? data.unmatched.length.toLocaleString() : 0} with no lead.`,
    )
  } catch (error) {
    console.error('[deal-tracker] lead stage sync error:', error instanceof Error ? error.message : error)
  }
}

export async function saveDealTrackerAfterConfirmation(
  entries: DealTrackerPreviewEntry[],
  options?: SaveDealTrackerAfterConfirmationOptions
): Promise<{ success: boolean; inserted: number; updated: number; failed: number; skipped?: number; error?: string }> {
  const onProgress = options?.onProgress
  try {
    const badGhl = entries.find((e) => isInvalidGhlStageForSave(e.ghl_stage))
    if (badGhl) {
      return {
        success: false,
        inserted: 0,
        updated: 0,
        failed: entries.length,
        error:
          'GHL Stage cannot be empty or "-" for any row. Use the Incomplete tab in the verification dialog to fix rows before saving.',
      }
    }

    const triggerFileId = options?.triggerFileId ?? options?.pendingRows?.fileId ?? null

    // Read the freeze list once and reuse it: saveDealTrackerEntries enforces it
    // for deal_tracker, and we apply it again below so commission_tracker and the
    // CRM lead sync skip the same policies. Throws if the list can't be read.
    const exceptionIndex = await fetchExceptionIndex()
    const unfrozen = <T extends { policy_number: string }>(rows: T[]): T[] =>
      partitionByException(exceptionIndex, rows, (r) => r.policy_number).kept

    if (options?.dealTrackerOnly) {
      try {
        const result = await saveDealTrackerEntries(entries, { onProgress, triggerFileId, exceptionIndex })
        await syncLeadStagesForSavedEntries(unfrozen(entries), onProgress)
        return {
          success: true,
          ...result,
        }
      } catch (error: any) {
        console.error('Error saving deal tracker entries (dealTrackerOnly):', error)
        return {
          success: false,
          inserted: 0,
          updated: 0,
          failed: entries.length,
          error: error.message || 'Failed to save deal tracker entries',
        }
      }
    }

    let entriesToSave = entries
    if (options?.pendingRows?.rows?.length) {
      const { targetTable, rows, fileId: pendingFileId } = options.pendingRows
      const agencyCarrierId = entries[0]?.agency_carrier_id
      const isCommissionTable = targetTable.endsWith('_commissions')

      // HARD GUARD:
      // Commission rows must be written only by Commission Report Save.
      // Deal tracker confirm must never insert commission table rows.
      if (isCommissionTable) {
        if (!agencyCarrierId || !pendingFileId) {
          throw new Error('Missing commission context while linking deal tracker to saved commission rows.')
        }
        onProgress?.('Linking deal tracker to saved commission rows...')
        const { data: existingRows, error: linkErr } = await supabase
          .from(targetTable)
          .select('id, policy_number')
          .eq('agency_carrier_id', agencyCarrierId)
          .eq('file_id', pendingFileId)
          .order('row_number', { ascending: true })
        if (linkErr) throw new Error(`Failed to load ${targetTable} for linking: ${linkErr.message}`)
        if (!existingRows || existingRows.length === 0) {
          throw new Error(
            'Commission rows are not saved yet. Please save the Commission Report first, then confirm deal tracker.'
          )
        }
        const policyNumberToId = new Map<string, string>()
        for (const r of existingRows) {
          const pn = String((r as { policy_number?: string }).policy_number ?? '')
          if (pn && !policyNumberToId.has(pn)) {
            policyNumberToId.set(pn, String((r as { id: string }).id))
          }
        }
        entriesToSave = entries.map(entry => {
          const id = policyNumberToId.get(entry.policy_number)
          if (!id) return entry
          const out = { ...entry }
          ;(out as any).source_commission_id = id
          ;(out as any).source_commission_table = targetTable
          return out
        })
      } else {
        onProgress?.('Writing policy/commission rows to database...')
        const BATCH_SIZE = 500
        const now = new Date().toISOString()
        const policyNumberToId = new Map<string, string>()
        for (let i = 0; i < rows.length; i += BATCH_SIZE) {
          const chunk = rows.slice(i, i + BATCH_SIZE).map((r: any) => {
            const row = { ...r, updated_at: now }
            delete (row as any).id
            delete (row as any).created_at
            return row
          })
          const { data: inserted, error } = await supabase
            .from(targetTable)
            .upsert(chunk, { onConflict: 'agency_carrier_id,policy_number', ignoreDuplicates: false })
            .select('id, policy_number')
          if (error) throw new Error(`Failed to write ${targetTable}: ${error.message}`)
          if (inserted) inserted.forEach((row: { id: string; policy_number: string }) => policyNumberToId.set(row.policy_number, row.id))
        }
        entriesToSave = entries.map(entry => {
          const id = policyNumberToId.get(entry.policy_number)
          if (!id) return entry
          const out = { ...entry }
          if (targetTable.endsWith('_policies')) (out as any).source_policy_id = id
          if (targetTable.endsWith('_commissions')) {
            ;(out as any).source_commission_id = id
            ;(out as any).source_commission_table = targetTable
          }
          return out
        })
      }
    }
    const result = await saveDealTrackerEntries(entriesToSave, { onProgress, triggerFileId, exceptionIndex })
    const pendingTarget = options?.pendingRows?.targetTable ?? ''
    const isCommissionPendingFlow = pendingTarget.endsWith('_commissions')
    // Frozen policies are excluded from the downstream syncs too, so an upload
    // leaves commission_tracker and the CRM lead untouched for them.
    const syncableEntries = unfrozen(entriesToSave)
    // Commission uploads: commission_tracker must be written only by Commission Report Save.
    if (!isCommissionPendingFlow) {
      await syncEditedEntriesToCommissionTracker(syncableEntries, onProgress)
    }
    await syncLeadStagesForSavedEntries(syncableEntries, onProgress)
    return {
      success: true,
      ...result,
    }
  } catch (error: any) {
    console.error('Error saving deal tracker entries:', error)
    return {
      success: false,
      inserted: 0,
      updated: 0,
      failed: entries.length,
      error: error.message || 'Failed to save deal tracker entries',
    }
  }
}
