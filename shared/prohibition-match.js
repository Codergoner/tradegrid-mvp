// Matches a tariff code against the schedules of the Customs (Prohibition of Exports) Order 2023 held in prohibition-order.js.
// Pure functions. A match is a prompt to read the item, not a legal determination: many items are narrower than the
// heading they print (used equipment, waste, goods with military insignia, quantities above a threshold).
import { PROHIBITION_ITEMS, PROHIBITION_ORDER } from './prohibition-order.js'

export { PROHIBITION_ITEMS, PROHIBITION_ORDER }

const digits = value => String(value ?? '').replace(/\D/g, '')

export const SCHEDULE_LABELS = {
  1: 'First Schedule: export absolutely prohibited',
  2: 'Second Schedule: export licence required',
  '3-I': 'Third Schedule Part I: export only in the manner provided',
  '3-II': 'Third Schedule Part II: species controlled under the International Trade in Endangered Species Act 2008'
}
const SCHEDULE_SHORT = { 1: 'First Schedule', 2: 'Second Schedule', '3-I': 'Third Schedule Part I', '3-II': 'Third Schedule Part II' }

/** A tariff code the way the gazette prints it: 44.03, 1401.20, 1511.90.20, 1511.10.00 00. */
export function formatTariffCode(code) {
  const d = digits(code)
  if (d.length <= 2) return `Chapter ${d}`
  if (d.length <= 4) return `${d.slice(0, 2)}.${d.slice(2)}`
  let out = `${d.slice(0, 4)}.${d.slice(4, 6)}`
  if (d.length > 6) out += `.${d.slice(6, 8)}`
  if (d.length > 8) out += ` ${d.slice(8)}`
  return out
}

export const itemLabel = item => `${SCHEDULE_SHORT[item.schedule] || item.schedule} item ${item.item}${item.sub ? ` ${item.sub}` : ''}`

// Wording that shows an item covers only part of the heading it prints, so the goods description decides.
const NARROW = /\b(used|insignia|celoreng|camou\w*|military|in excess of|exceeding|discarded|obsolete|off-specification|spent|contaminated)\b/i
const WASTE = /\b(wastes?|scrap|residues?|sludges?|dross|slags?)\b/i
// Headings that are themselves waste or scrap headings: a waste item printed against one of these covers the whole heading.
const WASTE_HEADINGS = ['2618', '2619', '2620', '2621', '271091', '271099', '3825', '3915', '4004', '4707', '7112', '7204', '7404', '7503', '7602', '7802', '7902', '8002', '8548', '8549']
const wording = item => String(item.goods || '').replace(/\((?:excluding|other than)[^)]*\)/gi, '')
// Part II lists species by name; a heading match there always depends on the species.
const narrower = (item, printed) => item.schedule === '3-II' || NARROW.test(wording(item)) || (WASTE.test(wording(item)) && !WASTE_HEADINGS.some(prefix => printed.startsWith(prefix)))
// A printed 8- or 10-digit line whose extra digits are all zero is the whole subheading (1511.10.00 00 is all of 1511.10).
const wholeSubheading = (printed, code) => /^0*$/.test(printed.slice(code.length))

/**
 * Items of the Order whose printed codes cover the given tariff code.
 * Returns [{ item, match, printed, rows }] where match is
 *   'listed'      – the code falls inside a code printed for the item
 *   'description' – as above, but the item's wording is narrower than the code, so the goods description decides
 *   'partial'     – the item prints a longer code that starts with the code given, so the full tariff code decides
 * Sorted most definite first. With collapse (the default) only the best row of each item is returned and `rows`
 * counts the rows of that item that matched. Destination matters only for the all-goods item.
 */
export function matchProhibitionOrder(hsCode, { destination = '', collapse = true } = {}) {
  const code = digits(hsCode)
  if (code.length < 6) return []
  const rank = { listed: 0, description: 1, partial: 2 }
  const order = (a, b) => rank[a.match] - rank[b.match] || b.printed.length - a.printed.length
  const hits = []
  for (const item of PROHIBITION_ITEMS) {
    if (item.allGoods) {
      if (destination && item.destination === destination) hits.push({ item, match: 'listed', printed: '', rows: 1 })
      continue
    }
    const candidates = []
    for (const printed of item.hs || []) {
      if (code.startsWith(printed)) {
        // "Chapter 25 excluding 25.01": an exclusion removes a less specific match only.
        if ((item.exclude || []).some(prefix => code.startsWith(prefix) && prefix.length > printed.length)) continue
        candidates.push({ match: narrower(item, printed) ? 'description' : 'listed', printed })
      } else if (printed.startsWith(code)) {
        candidates.push({ match: !wholeSubheading(printed, code) ? 'partial' : narrower(item, printed) ? 'description' : 'listed', printed })
      }
    }
    if (candidates.length) hits.push({ item, ...candidates.sort(order)[0], rows: 1 })
  }
  hits.sort(order)
  if (!collapse) return hits
  const byItem = new Map()
  for (const hit of hits) {
    const key = `${hit.item.schedule}/${hit.item.item}`
    if (byItem.has(key)) byItem.get(key).rows++
    else byItem.set(key, { ...hit })
  }
  return [...byItem.values()]
}

// Sub-item rows carry their parent's wording first ("Toxic wastes: …: Obsolete laboratory chemicals"); keep the specific end.
function shorten(text, max = 120) {
  if (text.length <= max) return text
  const parts = text.split(': ')
  if (parts.length > 1) {
    const last = parts[parts.length - 1], first = parts[0]
    const head = first.length > 48 ? `${first.slice(0, 47).trimEnd()}…` : first
    return `${head}: ${last.length > max - 52 ? `${last.slice(0, max - 53).trimEnd()}…` : last}`
  }
  return `${text.slice(0, max - 1).trimEnd()}…`
}

/** One sentence for a hit, for hints, the HS lookup and the PDF. */
export function describeOrderHit(hit) {
  const { item, match, printed } = hit
  const what = `${itemLabel(item)} (${shorten(item.goods || 'listed goods')})${hit.rows > 1 ? ` and ${hit.rows - 1} more entr${hit.rows === 2 ? 'y' : 'ies'} of this item` : ''}`
  const need = item.instrument === 'absolutely prohibited'
    ? 'export is absolutely prohibited'
    : `${item.instrument || 'approval'}${item.authority ? ` from ${item.authority}` : ''}`
  if (item.allGoods) return `${what}: ${need}.`
  if (match === 'listed') return `${what}, printed code ${formatTariffCode(printed)}: ${need}.`
  if (match === 'description') return `${what}, printed code ${formatTariffCode(printed)}: ${need}, if the goods match that description.`
  return `${what}: the Order prints ${formatTariffCode(printed)}, so it depends on the full tariff code. If it applies: ${need}.`
}

/** Totals for the register page. */
export const prohibitionOrderStats = () => ({
  items: new Set(PROHIBITION_ITEMS.map(item => `${item.schedule}/${item.item}`)).size,
  rows: PROHIBITION_ITEMS.length,
  codes: new Set(PROHIBITION_ITEMS.flatMap(item => item.hs || [])).size,
  authorities: new Set(PROHIBITION_ITEMS.map(item => item.authority).filter(Boolean)).size
})
