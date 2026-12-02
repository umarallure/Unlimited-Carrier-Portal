/**
 * Hook for handling deal tracker processing after file uploads
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { processDealTrackerAfterUpload, saveDealTrackerAfterConfirmation } from './dealTrackerUpload'
import type { DealTrackerPreviewEntry } from './dealTracker'
import type { PendingRowsPayload } from './dealTrackerUpload'
import { supabase } from './supabaseClient'

export function useDealTrackerUpload() {
  const [verificationEntries, setVerificationEntries] = useState<DealTrackerPreviewEntry[]>([])
  const [showVerification, setShowVerification] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [previewLoadingMessage, setPreviewLoadingMessage] = useState<string | null>(null)
  const [pendingRows, setPendingRows] = useState<PendingRowsPayload | null>(null)
  const [saveProgressLogs, setSaveProgressLogs] = useState<string[]>([])

  const verificationEntriesRef = useRef<DealTrackerPreviewEntry[]>([])
  const pendingRowsRef = useRef<PendingRowsPayload | null>(null)
  const triggerFileIdRef = useRef<string | null>(null)
  useEffect(() => {
    verificationEntriesRef.current = verificationEntries
  }, [verificationEntries])
  useEffect(() => {
    pendingRowsRef.current = pendingRows
  }, [pendingRows])

  const createEmptyManualEntry = (agencyCarrierId: string, carrierCode: string): DealTrackerPreviewEntry => ({
    agency_carrier_id: agencyCarrierId,
    name: null,
    tasks: null,
    ghl_name: null,
    ghl_stage: null,
    policy_status: null,
    deal_creation_date: null,
    commission_date: null,
    policy_number: '',
    carrier: carrierCode,
    carrier_id: null,
    deal_value: null,
    cc_value: null,
    charge_back: null,
    notes: null,
    status: null,
    last_updated: new Date().toISOString(),
    sales_agent: null,
    writing_number: null,
    commission_type: null,
    effective_date: null,
    call_center: null,
    phone_number: null,
    cc_pmt_ws: null,
    cc_cb_ws: null,
    carrier_status: null,
    policy_type: null,
    daily_deal_flow_fetched: false,
    daily_deal_flow_fetched_at: null,
    source_policy_table: null,
    source_policy_id: null,
    source_commission_table: null,
    source_commission_id: null,
    isNew: true,
    isUpdated: false,
  })

  /**
   * Process deal tracker after upload if needed
   * Returns true if verification dialog should be shown.
   * Pass pendingRows when commission rows are deferred until Commission Report Save (Aetna, AMAM, MOH, etc.).
   */
  const processAfterUpload = async (
    agencyCarrierId: string,
    fileId: string,
    carrierCode: string,
    fileType: string,
    pendingRowsPayload?: PendingRowsPayload
  ): Promise<boolean> => {
    console.log('[Deal Tracker Hook] processAfterUpload called', {
      agencyCarrierId,
      fileId,
      carrierCode,
      fileType,
      hasPendingRows: !!pendingRowsPayload,
    })

    const upperCode = (carrierCode || '').toUpperCase()
    // Only process supported carriers for Policy and Commission files
    const shouldProcess =
      (upperCode === 'AETNA' ||
        upperCode === 'AMAM' ||
        upperCode === 'MOH' ||
        upperCode === 'RNA' ||
        upperCode === 'TRANSAMERICA' ||
        upperCode === 'LIBERTY' ||
        upperCode === 'COREBRIDGE' ||
        upperCode === 'AFLAC' ||
        upperCode === 'SENTINEL' ||
        upperCode === 'AHL' ||
        upperCode === 'AMERICO' ||
        upperCode === 'ETHOS') &&
      (fileType === 'Policy' || fileType === 'Commission')
    if (!shouldProcess) {
      console.log('[Deal Tracker Hook] Skipping - conditions not met:', {
        carrierCode,
        fileType,
        shouldProcess,
      })
      return false
    }

    setPendingRows(pendingRowsPayload ?? null)
    triggerFileIdRef.current = fileId
    setProcessing(true)
    const rowCount = pendingRowsPayload?.rows?.length ?? 0
    if (rowCount > 0) {
      setPreviewLoadingMessage(`Looking up call center/phone for ${rowCount.toLocaleString()} policies… (15–60s for large files)`)
      setShowVerification(true)
      setVerificationEntries([])
    }
    try {
      console.log('[Deal Tracker Hook] Calling processDealTrackerAfterUpload...')
      const result = await processDealTrackerAfterUpload(
        agencyCarrierId,
        fileId,
        carrierCode,
        fileType,
        pendingRowsPayload
      )

      console.log('[Deal Tracker Hook] Result:', {
        success: result.success,
        entryCount: result.previewEntries?.length || 0,
        error: result.error,
      })

      setPreviewLoadingMessage(null)
        // Show verification dialog for user to review and confirm before saving
        // Show verification dialog for user to review and confirm before saving
      if (result.success && result.previewEntries && result.previewEntries.length > 0) {
        console.log('[Deal Tracker Hook] Setting verification entries and showing dialog')
        setVerificationEntries(result.previewEntries)
        setShowVerification(true)
        return true
      } else if (result.success && upperCode === 'RNA' && fileType === 'Commission') {
        // No ADVANCE section found in RNA commission statement; keep flow editable
        // by opening deal tracker with a blank row users can fill manually.
        setVerificationEntries([createEmptyManualEntry(agencyCarrierId, upperCode)])
        setShowVerification(true)
        return true
      } else {
        console.log('[Deal Tracker Hook] No entries to process:', {
          success: result.success,
          hasEntries: !!(result.previewEntries && result.previewEntries.length > 0),
          error: result.error,
        })
      }
    } catch (error) {
      setPreviewLoadingMessage(null)
      console.error('[Deal Tracker Hook] Error processing deal tracker:', error)
      console.error('[Deal Tracker Hook] Error stack:', error instanceof Error ? error.stack : 'No stack')
    } finally {
      setProcessing(false)
    }

    return false
  }

  /**
   * Save deal tracker entries after user confirmation.
   * Pass edited entries from the verification dialog so user edits are persisted.
   * When pendingRows was set (deferred write), policy/commission rows are written first, then deal_tracker.
   */
  const confirmAndSave = useCallback(async (entriesToSave?: DealTrackerPreviewEntry[]): Promise<void> => {
    const toSave = entriesToSave ?? verificationEntriesRef.current
    if (toSave.length === 0) {
      return
    }

    setProcessing(true)
    setSaveProgressLogs([])
    const onProgress = (msg: string) => {
      setSaveProgressLogs(prev => [...prev, msg])
    }
    try {
      const result = await saveDealTrackerAfterConfirmation(toSave, {
        pendingRows: pendingRowsRef.current ?? undefined,
        onProgress,
        triggerFileId: triggerFileIdRef.current,
      })

      if (!result.success) {
        throw new Error(result.error || 'Failed to save deal tracker entries')
      }

      setVerificationEntries([])
      setShowVerification(false)
      setPendingRows(null)
      triggerFileIdRef.current = null
      setSaveProgressLogs([])
    } catch (error) {
      console.error('Error saving deal tracker entries:', error)
      throw error
    } finally {
      setProcessing(false)
    }
  }, [])

  /**
   * Save deal_tracker rows only (Next → Commission Report). Does not insert deferred commission rows
   * or sync commission_tracker; full confirmAndSave runs after Commission Report Save.
   *
   * For commission flows we deliberately strip deal_value / cc_value / charge_back and the
   * source_commission_* link from the *saved* payload — those values originate from in-memory
   * commission rows that have not been written to amam_commissions yet. If the user abandons
   * the Commission Report dialog (or chooses Save deal tracker only), deal_tracker would
   * otherwise carry a financial number with no matching commission_tracker entry.
   *
   * The unstripped entries stay in verificationEntriesRef so the eventual confirmAndSave
   * (after Commission Report Save) re-applies the real financials and links source_commission_id.
   */
  const confirmDealTrackerOnly = useCallback(async (entriesToSave?: DealTrackerPreviewEntry[]): Promise<void> => {
    const toSave = entriesToSave ?? verificationEntriesRef.current
    if (toSave.length === 0) {
      throw new Error('No deal tracker rows to save.')
    }
    verificationEntriesRef.current = toSave
    setVerificationEntries(toSave)

    const isCommissionFlow = pendingRowsRef.current?.targetTable?.endsWith('_commissions') === true
    const entriesForDb = isCommissionFlow
      ? toSave.map((e) => ({
          ...e,
          deal_value: null,
          cc_value: null,
          charge_back: null,
          source_commission_table: null,
          source_commission_id: null,
        }))
      : toSave

    setProcessing(true)
    setSaveProgressLogs([])
    const onProgress = (msg: string) => {
      setSaveProgressLogs(prev => [...prev, msg])
    }
    try {
      const result = await saveDealTrackerAfterConfirmation(entriesForDb, {
        dealTrackerOnly: true,
        onProgress,
        triggerFileId: triggerFileIdRef.current,
      })

      if (!result.success) {
        throw new Error(result.error || 'Failed to save deal tracker entries')
      }

      setSaveProgressLogs([])
    } catch (error) {
      console.error('Error saving deal tracker (preview step):', error)
      throw error
    } finally {
      setProcessing(false)
    }
  }, [])

  /**
   * Cancel verification and clear entries.
   * When there was a deferred write, deletes the file row so policy/commission data is never written.
   */
  const cancelVerification = async () => {
    const hadPending = pendingRows != null
    if (hadPending && pendingRows.fileId) {
      try {
        await supabase.from('files').delete().eq('id', pendingRows.fileId)
        console.log('[Deal Tracker Hook] Cancelled: deleted file row', pendingRows.fileId)
      } catch (e) {
        console.error('[Deal Tracker Hook] Failed to delete file row on cancel:', e)
      }
    }
    setVerificationEntries([])
    setShowVerification(false)
    setPendingRows(null)
    triggerFileIdRef.current = null
    setPreviewLoadingMessage(null)
  }

  return {
    verificationEntries,
    showVerification,
    processing,
    previewLoadingMessage,
    saveProgressLogs,
    processAfterUpload,
    confirmAndSave,
    confirmDealTrackerOnly,
    cancelVerification,
    setShowVerification,
  }
}
