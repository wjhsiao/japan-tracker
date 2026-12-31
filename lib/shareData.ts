import { Expense, Trip, Currency, CATEGORIES } from './types'
import { sumJPY } from './utils'
import { sumTWD, expenseTWD, toTripCurrency } from './currency'
import { expensesForTrip } from './settings'

export type ShareTheme =
  | 'RECURRENT_FEED'
  | 'NEWSPAPER_CLIP'
  | 'RETRO_ANIME'
  | 'RETRO_POSTCARD'
  | 'MAGAZINE'
  | 'TICKET'
  | 'GAME'
  | 'POLAROID'

export interface ShareData {
  date: string
  totalAmount: number
  totalAmountTWD: number
  /** Which currency totalAmount / topItemAmount are in — the owning trip's currency. */
  currency: Currency
  count: number
  /** Largest single expense that day (store name preferred, else category) */
  topItemName: string
  topItemAmount: number
}

/* ── Trip recap (Wrapped-style) ───────────────────────────── */

export interface CategoryBar {
  label: string
  emoji: string
  value: number
  pct: number
  colorClass: string
}

export interface TripRecap {
  name: string
  /** 'daily' ledgers get monthly wording on the recap card. */
  kind: 'travel' | 'daily'
  total: number
  totalTWD: number
  /** Which currency total / dailyAvg / biggestDay.amount / biggestItem.amount are in. */
  currency: Currency
  days: number
  count: number
  dailyAvg: number
  topCategory: { name: string; emoji: string; pct: number } | null
  biggestDay: { date: string; amount: number } | null
  biggestItem: { name: string; amount: number } | null
  categoryBars: CategoryBar[]
  byPerson: { name: string; amount: number; amountTWD: number; pct: number }[]
}

/** Solid bar fill per category index (parallel to CATEGORIES order). */
const CAT_BAR = [
  'bg-orange-400', 'bg-yellow-400', 'bg-blue-400', 'bg-pink-400',
  'bg-purple-400', 'bg-rose-400', 'bg-green-400', 'bg-indigo-400', 'bg-gray-400',
]

export function buildTripRecap(expenses: Expense[], trip: Trip, payer?: string): TripRecap {
  const items = expensesForTrip(expenses, trip, payer)
  const total = sumJPY(items)
  // Drift-free: sums each expense's TWD value as stored at save time, not total × today's rate.
  const totalTWD = Math.round(sumTWD(items, trip.exchangeRate))
  const days = Math.max(1, trip.tripDays)

  // Category aggregation (by amount)
  const byCat = new Map<string, number>()
  for (const e of items) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amountJPY)
  const categoryBars: CategoryBar[] = CATEGORIES
    .map((c, i) => ({
      label: c.value,
      emoji: c.emoji,
      value: byCat.get(c.value) ?? 0,
      pct: total > 0 ? Math.round(((byCat.get(c.value) ?? 0) / total) * 100) : 0,
      colorClass: CAT_BAR[i % CAT_BAR.length],
    }))
    .filter(b => b.value > 0)
    .sort((a, b) => b.value - a.value)
  const topCategory = categoryBars[0]
    ? { name: categoryBars[0].label, emoji: categoryBars[0].emoji, pct: categoryBars[0].pct }
    : null

  // Biggest day (by summed amount)
  const byDay = new Map<string, number>()
  for (const e of items) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amountJPY)
  let biggestDay: { date: string; amount: number } | null = null
  for (const [date, amount] of byDay) {
    if (!biggestDay || amount > biggestDay.amount) biggestDay = { date, amount }
  }

  // Biggest single expense
  let top: Expense | null = null
  for (const e of items) if (!top || e.amountJPY > top.amountJPY) top = e
  const biggestItem = top ? { name: top.storeName || top.category, amount: top.amountJPY } : null

  // Per-person aggregation
  const byPersonMap = new Map<string, number>()
  const byPersonTWDMap = new Map<string, number>()
  for (const e of items) {
    byPersonMap.set(e.paidBy, (byPersonMap.get(e.paidBy) ?? 0) + e.amountJPY)
    byPersonTWDMap.set(e.paidBy, (byPersonTWDMap.get(e.paidBy) ?? 0) + expenseTWD(e, trip.exchangeRate))
  }
  const byPerson = [...byPersonMap.entries()]
    .map(([name, amount]) => ({
      name,
      amount,
      amountTWD: Math.round(byPersonTWDMap.get(name) ?? 0),
      pct: total > 0 ? Math.round((amount / total) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  return {
    name: trip.name,
    kind: trip.kind ?? 'travel',
    total,
    totalTWD,
    currency: trip.currency,
    days,
    count: items.length,
    dailyAvg: Math.round(total / days),
    topCategory,
    biggestDay,
    biggestItem,
    categoryBars: categoryBars.slice(0, 5),
    byPerson,
  }
}

/** Which optional info the user chose to show on the card (金句 is always the hero). */
export interface ShareFields {
  showAmount: boolean
  showDayNumber: boolean
  showLocation: boolean
  showCount: boolean
  /** Weather string e.g. "☀️ 26°C"; empty = off */
  weather: string
}

export const DEFAULT_SHARE_FIELDS: ShareFields = {
  showAmount: true,
  showDayNumber: false,
  showLocation: true,
  showCount: false,
  weather: '',
}

/**
 * Secondary info chips (excludes amount & location, which themes place in their
 * own dedicated slots). Used for a theme's status / meta line.
 */
export function metaChips(d: ShareData, f: ShareFields, dayNumber: number): string[] {
  const parts: string[] = []
  if (f.showDayNumber && dayNumber > 0) parts.push(`Day ${dayNumber}`)
  if (f.weather) parts.push(f.weather)
  if (f.showCount && d.count > 0) parts.push(`${d.count} 筆`)
  return parts
}

/** Build the data payload for a share card from a given day's expenses. */
export function buildShareData(
  expenses: Expense[],
  date: string,
  trip: Trip,
  payer?: string
): ShareData {
  const dayExpenses = expenses
    .filter(e => e.date === date && (!payer || e.paidBy === payer))
    .map(e => toTripCurrency(e, trip))
  const totalAmount = sumJPY(dayExpenses)
  // Drift-free: sums each expense's TWD value as stored at save time.
  const totalAmountTWD = Math.round(sumTWD(dayExpenses, trip.exchangeRate))

  // Largest single expense → its store name (fallback to category)
  let top: Expense | null = null
  for (const e of dayExpenses) {
    if (!top || e.amountJPY > top.amountJPY) top = e
  }
  const topItemName = top ? (top.storeName || top.category) : '—'
  const topItemAmount = top ? top.amountJPY : 0

  return {
    date,
    totalAmount,
    totalAmountTWD,
    currency: trip.currency,
    count: dayExpenses.length,
    topItemName,
    topItemAmount,
  }
}
