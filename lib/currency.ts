import type { Currency } from './types'
import { CURRENCIES } from './utils'

/** Round to 2 decimal places, avoiding floating-point noise (e.g. 0.1 + 0.2). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Round to a currency's native precision — 0 decimals for JPY/TWD/KRW, 2 for USD/EUR. */
export function roundToCurrency(n: number, currency: Currency): number {
  const decimals = CURRENCIES.find(c => c.code === currency)?.decimals ?? 0
  if (decimals === 0) return Math.round(n)
  const factor = 10 ** decimals
  return Math.round((n + Number.EPSILON) * factor) / factor
}

/**
 * Convert an amount the user typed into both the trip's own currency and TWD.
 *
 * `inputIsTWD` — true when the user typed the TWD side of the dual-currency toggle.
 * Only meaningful for a non-TWD trip; a TWD trip never shows that toggle (its own
 * currency already is TWD), so the TWD branch short-circuits with no conversion —
 * this is what removes the exchange-rate drift that plagued single-currency JPY math.
 */
export function convertAmount(
  inputAmount: number,
  inputIsTWD: boolean,
  tripCurrency: Currency,
  rateToTWD: number
): { amount: number; baseAmountTWD: number } {
  if (tripCurrency === 'TWD') {
    const amount = roundToCurrency(inputAmount, 'TWD')
    return { amount, baseAmountTWD: amount }
  }
  if (!inputIsTWD) {
    const amount = roundToCurrency(inputAmount, tripCurrency)
    return { amount, baseAmountTWD: round2(amount * rateToTWD) }
  }
  const baseAmountTWD = round2(inputAmount)
  const amount = roundToCurrency(rateToTWD > 0 ? baseAmountTWD / rateToTWD : 0, tripCurrency)
  return { amount, baseAmountTWD }
}

/**
 * The TWD value of a single expense for display — prefers the value stored at
 * save time (`baseAmountTWD`) so historical amounts don't drift when the trip's
 * exchange rate is later changed. Falls back to a live conversion only for
 * records saved before this field existed.
 */
export function expenseTWD(e: { amountJPY: number; baseAmountTWD?: number }, fallbackRate: number): number {
  return e.baseAmountTWD ?? round2(e.amountJPY * fallbackRate)
}

/** Sum of expenseTWD() across a list — the drift-free way to total a period in TWD. */
export function sumTWD<T extends { amountJPY: number; baseAmountTWD?: number }>(
  items: T[],
  fallbackRate: number
): number {
  return items.reduce((s, e) => s + expenseTWD(e, fallbackRate), 0)
}

/**
 * Express an expense in the viewing trip's currency, so sums/lists never mix units.
 *
 * Why: `amountJPY` holds whatever currency the row was saved in (see Expense.currency).
 * A row saved under the old single-currency app is JPY-denominated; if its date falls
 * inside a TWD trip, adding it straight into that trip's total would add yen to dollars.
 * Rows already in the trip's currency pass through untouched (same object), so the
 * normal case is unchanged. Otherwise convert via the TWD value stored at save time
 * (`baseAmountTWD`, drift-free). If that can't be determined, leave the row as is
 * rather than invent a number.
 */
export function toTripCurrency<
  T extends { amountJPY: number; currency?: Currency; baseAmountTWD?: number; exchangeRateUsed?: number }
>(e: T, trip: { currency: Currency; exchangeRate: number }): T {
  const from = e.currency ?? trip.currency
  if (from === trip.currency) return e

  const twd = e.baseAmountTWD
    ?? (from === 'TWD' ? e.amountJPY : (e.exchangeRateUsed ? e.amountJPY * e.exchangeRateUsed : undefined))
  if (twd === undefined || !Number.isFinite(twd)) return e

  const amount = trip.currency === 'TWD' ? twd : (trip.exchangeRate > 0 ? twd / trip.exchangeRate : NaN)
  if (!Number.isFinite(amount)) return e

  return { ...e, amountJPY: roundToCurrency(amount, trip.currency), currency: trip.currency }
}

/** Apply a credit card's overseas fee/cashback to a TWD base amount → estimated statement total. */
export function calcCardTotal(baseAmountTWD: number, feeRate: number, cashbackRate: number): number {
  return round2(baseAmountTWD * (1 + feeRate - cashbackRate))
}

/** Decimal rate (0.015) → percent for display, rounded to avoid floating-point noise (e.g. 1.4999999999999998). */
export function pct(n: number): number {
  return Math.round(n * 10000) / 100
}
