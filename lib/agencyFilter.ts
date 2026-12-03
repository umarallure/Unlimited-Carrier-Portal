/**
 * Deal Tracker agency filter: a deal belongs to the agency whose carrier link
 * (deal_tracker.agency_carrier_id) it was uploaded under. Agent names are not used,
 * because an agent can move between agencies and carriers spell names differently.
 */

/** Matches no row; used so an agency with no carrier links returns nothing rather than everything. */
const NO_MATCH_ID = '00000000-0000-0000-0000-000000000000'

export interface AgencyLink {
  id: string
  agencyName: string
}

/** Distinct agency names, sorted, for the filter dropdown. */
export function agencyNamesFromLinks(links: AgencyLink[]): string[] {
  return Array.from(new Set(links.map((l) => l.agencyName).filter(Boolean))).sort()
}

/** agency_carrier ids for the selected agencies; undefined when no agency is selected. */
export function agencyCarrierIdsForAgencies(links: AgencyLink[], selected: string[]): string[] | undefined {
  if (selected.length === 0) return undefined
  const wanted = new Set(selected)
  const ids = links.filter((l) => wanted.has(l.agencyName)).map((l) => l.id)
  return ids.length > 0 ? ids : [NO_MATCH_ID]
}
