'use client'

import { Expense, Settings, Trip, DEFAULT_SETTINGS, DEFAULT_TRIP_ID } from './types'
import { localDate } from './utils'
import { toTripCurrency } from './currency'

const KEY = 'japan-tracker:settings'

export function loadSettings(): Settings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}')

    // Migrate old person1Name / person2Name to people[]
    if (!raw.people && (raw.person1Name || raw.person2Name)) {
      raw.people = [raw.person1Name || '', raw.person2Name || ''].filter(Boolean)
      delete raw.person1Name
      delete raw.person2Name
    }

    // Migrate old flat trip fields (budgetJPY / tripDays / startDate) → trips[]
    if (!raw.trips) {
      raw.trips = [{
        id: DEFAULT_TRIP_ID,
        name: '我的旅程',
        startDate: raw.startDate ?? DEFAULT_SETTINGS.trips[0].startDate,
        tripDays: raw.tripDays ?? 7,
        budgetJPY: raw.budgetJPY ?? 150000,
      }]
      raw.activeTripId = DEFAULT_TRIP_ID
      delete raw.startDate
      delete raw.tripDays
      delete raw.budgetJPY
    }

    // Pre-multi-currency data had one global JPY→TWD rate — reuse it as the
    // fallback exchangeRate for any trip that doesn't have its own yet.
    const legacyGlobalRate: number =
      typeof raw.exchangeRateJPYtoTWD === 'number'
        ? raw.exchangeRateJPYtoTWD
        : DEFAULT_SETTINGS.trips[0].exchangeRate

    // Migrate each trip to the multi-currency shape: budgetJPY → budget,
    // default currency/exchangeRate for any trip created before this feature.
    raw.trips = (raw.trips as Array<Record<string, unknown>>).map(t => {
      const budget = typeof t.budget === 'number' ? t.budget
        : typeof t.budgetJPY === 'number' ? t.budgetJPY : 150000
      const currency = typeof t.currency === 'string' ? t.currency : 'JPY'
      const exchangeRate = typeof t.exchangeRate === 'number' ? t.exchangeRate : legacyGlobalRate
      const migrated: Record<string, unknown> = { ...t, budget, currency, exchangeRate }
      delete migrated.budgetJPY
      return migrated
    })
    delete raw.exchangeRateJPYtoTWD

    return { ...DEFAULT_SETTINGS, ...raw }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s))
}

/* ── Trip helpers ─────────────────────────────────────────── */

/**
 * The date range a ledger actually covers. A 'travel' ledger is returned as stored. A
 * 'daily' ledger is the calendar month `monthOffset` months from `now` (0 = this month),
 * so it rolls over by itself and never needs a new ledger each month. Pure: `now` is
 * injectable for tests.
 */
export function resolveTrip(t: Trip, monthOffset = 0, now: Date = new Date()): Trip {
  if (t.kind !== 'daily') return t
  const first = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return { ...t, startDate: localDate(first), tripDays: days }
}

/** The active ledger with its real date range (daily ledgers resolved to the chosen month). */
export function getActiveTrip(s: Settings): Trip {
  const t = s.trips.find(x => x.id === s.activeTripId) ?? s.trips[0] ?? DEFAULT_SETTINGS.trips[0]
  return resolveTrip(t, Math.min(0, s.monthOffset ?? 0))
}

/** Inclusive end date (YYYY-MM-DD) of a trip. Uses local date math (no UTC shift). */
export function tripEndDate(t: Trip): string {
  const d = new Date(t.startDate + 'T00:00:00')
  d.setDate(d.getDate() + Math.max(0, t.tripDays - 1))
  return localDate(d)
}

/** Is a given date within the trip's inclusive range? */
export function isInTrip(date: string, t: Trip): boolean {
  const d = date.slice(0, 10)
  return d >= t.startDate && d <= tripEndDate(t)
}

/** Filter expenses to a trip's date range. */
export function expensesInTrip<T extends { date: string }>(items: T[], t: Trip): T[] {
  return items.filter(e => isInTrip(e.date, t))
}

/**
 * The expenses to show/sum for a trip: filtered to its date range AND expressed in
 * the trip's currency (rows saved in another currency are converted — see
 * toTripCurrency). Use this, not expensesInTrip, anywhere amounts are displayed or added.
 *
 * `payer`: when given, keep only expenses paid by that person (the per-person view).
 */
export function expensesForTrip(items: Expense[], t: Trip, payer?: string): Expense[] {
  return expensesInTrip(items, t)
    .filter(e => !payer || e.paidBy === payer)
    .map(e => toTripCurrency(e, t))
}

/**
 * Whose expenses this device should show: `me` when the "only mine" view is on and
 * `me` is still a name in the people list; otherwise undefined (= everyone).
 * (Guards against a renamed/removed person leaving a stale `me` that matches nothing.)
 */
export function viewPayer(s: Settings): string | undefined {
  return s.viewMine && s.me && s.people.includes(s.me) ? s.me : undefined
}
