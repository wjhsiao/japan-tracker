'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import PageShell from './components/layout/PageShell'
import CategoryBadge from './components/expenses/CategoryBadge'
import { Settings } from '@/lib/types'
import { loadSettings, saveSettings, getActiveTrip, expensesForTrip, viewPayer, tripEndDate } from '@/lib/settings'
import { useExpenses } from '@/lib/useExpenses'
import { formatAmount, formatDate, sumJPY, today, daysBetween, prettyRange } from '@/lib/utils'
import { sumTWD } from '@/lib/currency'

export default function Dashboard() {
  const { expenses, loading, error, refresh } = useExpenses()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [toast, setToast] = useState('')

  useEffect(() => {
    setSettings(loadSettings())
    try {
      const t = sessionStorage.getItem('japan-tracker:toast')
      if (t) {
        sessionStorage.removeItem('japan-tracker:toast')
        setToast(t)
        setTimeout(() => setToast(''), 2500)
      }
    } catch {}
  }, [])

  if (!settings) return null

  const trip = getActiveTrip(settings)
  const isTWDTrip = trip.currency === 'TWD'
  const isDaily = trip.kind === 'daily'
  const monthOffset = Math.min(0, settings.monthOffset ?? 0)
  // Daily ledgers are one calendar month; label it by that month (trip.startDate is its 1st).
  const monthNum = Number(trip.startDate.slice(5, 7))
  const monthTitle = `${trip.startDate.slice(0, 4)} 年 ${monthNum} 月`
  const payer = viewPayer(settings)
  const tripExpenses = expensesForTrip(expenses, trip, payer)

  const todayStr = today()
  const todayExpenses = tripExpenses.filter(e => e.date === todayStr)
  const todayTotal = sumJPY(todayExpenses)
  const tripTotal = sumJPY(tripExpenses)
  const remaining = trip.budget - tripTotal
  const pct = trip.budget > 0 ? Math.min((tripTotal / trip.budget) * 100, 100) : 0
  const overBudget = remaining < 0

  const elapsed = Math.min(Math.max(daysBetween(trip.startDate, todayStr) + 1, 1), trip.tripDays)
  const daysLeft = Math.max(0, trip.tripDays - elapsed)
  const dailyAvg = elapsed > 0 ? tripTotal / elapsed : 0
  const dailyBudget = daysLeft > 0 ? remaining / daysLeft : 0
  // dailyAvg is an average of historical spend → derive its TWD side from the drift-free
  // sum. dailyBudget is a live projection (budget minus spend so far), not a historical
  // record, so a live rate conversion is the correct (and only available) TWD figure.
  const dailyAvgTWD = elapsed > 0 ? sumTWD(tripExpenses, trip.exchangeRate) / elapsed : 0
  const dailyBudgetTWD = dailyBudget * trip.exchangeRate

  const recent = [...tripExpenses]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5)

  function switchTrip(id: string) {
    // Switching ledgers always lands on "this month" for a daily one.
    const next = { ...settings!, activeTripId: id, monthOffset: 0 }
    setSettings(next)
    saveSettings(next)
  }
  function setMonthOffset(offset: number) {
    const next = { ...settings!, monthOffset: Math.min(0, offset) }
    setSettings(next)
    saveSettings(next)
  }
  function setViewMine(viewMine: boolean) {
    const next = { ...settings!, viewMine }
    setSettings(next)
    saveSettings(next)
  }

  return (
    <PageShell
      title="🗾 Japan Tracker"
      action={
        <Link href="/settings" className="rounded-full p-2 text-gray-400 hover:bg-gray-100">
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M7.84 1.804A1 1 0 018.82 1h2.36a1 1 0 01.98.804l.331 1.652a6.993 6.993 0 011.929 1.115l1.598-.54a1 1 0 011.186.447l1.18 2.044a1 1 0 01-.205 1.251l-1.267 1.113a7.047 7.047 0 010 2.228l1.267 1.113a1 1 0 01.206 1.25l-1.18 2.045a1 1 0 01-1.187.447l-1.598-.54a6.993 6.993 0 01-1.929 1.115l-.33 1.652a1 1 0 01-.98.804H8.82a1 1 0 01-.98-.804l-.331-1.652a6.993 6.993 0 01-1.929-1.115l-1.598.54a1 1 0 01-1.186-.447l-1.18-2.044a1 1 0 01.205-1.251l1.267-1.114a7.05 7.05 0 010-2.227L1.821 7.773a1 1 0 01-.206-1.25l1.18-2.045a1 1 0 011.187-.447l1.598.54A6.993 6.993 0 017.51 3.456l.33-1.652zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
          </svg>
        </Link>
      }
    >
      {toast && (
        <div className="fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white shadow-lg animate-[fadeIn_0.2s_ease-out]">
          ✓ {toast}
        </div>
      )}
      <div className="space-y-4 px-4">
        {/* Trip switcher */}
        {settings.trips.length > 1 ? (
          <div className="space-y-1.5">
            <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1">
              {settings.trips.map(t => (
                <button key={t.id} onClick={() => switchTrip(t.id)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                    t.id === trip.id
                      ? 'border-red-500 bg-red-50 text-red-700'
                      : 'border-gray-200 bg-white text-gray-500'
                  }`}>
                  {t.name}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-400 px-1">{prettyRange(trip.startDate, tripEndDate(trip))}</p>
          </div>
        ) : (
          <p className="text-xs font-medium text-gray-500">
            {trip.name} · {prettyRange(trip.startDate, tripEndDate(trip))}
          </p>
        )}

        {/* Month stepper — a daily ledger only shows one month, so let people look back */}
        {isDaily && (
          <div className="flex items-center gap-2 text-sm">
            <button onClick={() => setMonthOffset(monthOffset - 1)} aria-label="上個月"
              className="rounded-full border border-gray-200 bg-white px-3 py-1 font-medium text-gray-600">‹</button>
            <span className="font-semibold text-gray-700">{monthTitle}</span>
            <button onClick={() => setMonthOffset(monthOffset + 1)} disabled={monthOffset >= 0} aria-label="下個月"
              className="rounded-full border border-gray-200 bg-white px-3 py-1 font-medium text-gray-600 disabled:opacity-30">›</button>
            {monthOffset < 0 && (
              <button onClick={() => setMonthOffset(0)}
                className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">回到本月</button>
            )}
          </div>
        )}

        {/* Whose expenses: only offered once this device knows who "me" is (Settings → 我是誰) */}
        {settings.me && settings.people.includes(settings.me) && (
          <div className="flex w-fit rounded-full border border-gray-200 bg-white p-0.5 text-xs font-medium">
            <button onClick={() => setViewMine(false)}
              className={`rounded-full px-3 py-1 transition ${!payer ? 'bg-red-600 text-white' : 'text-gray-500'}`}>
              全家
            </button>
            <button onClick={() => setViewMine(true)}
              className={`rounded-full px-3 py-1 transition ${payer ? 'bg-red-600 text-white' : 'text-gray-500'}`}>
              我（{settings.me}）
            </button>
          </div>
        )}

        {/* Today */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
          <div className="flex items-start justify-between">
            <p className="text-sm font-medium text-gray-500">今日花費</p>
            {todayExpenses.length > 0 && (
              <Link href={`/share?date=${todayStr}`}
                className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-200 transition">
                📤 分享今天
              </Link>
            )}
          </div>
          <p className="mt-1 text-4xl font-bold text-gray-900">{formatAmount(todayTotal, trip.currency)}</p>
          {!isTWDTrip && (
            <p className="mt-0.5 text-sm text-gray-400">{formatAmount(sumTWD(todayExpenses, trip.exchangeRate), 'TWD')}</p>
          )}
          <p className="mt-2 text-xs text-gray-400">{todayExpenses.length} 筆消費 · {formatDate(todayStr)}</p>
        </div>

        {/* Budget progress */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-gray-500">
                {isDaily ? (monthOffset === 0 ? '本月花費' : `${monthNum} 月花費`) : '旅遊總花費'}
              </p>
              <p className="mt-0.5 text-2xl font-bold text-gray-900">{formatAmount(tripTotal, trip.currency)}</p>
              {!isTWDTrip && (
                <p className="text-xs text-gray-400">{formatAmount(sumTWD(tripExpenses, trip.exchangeRate), 'TWD')}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-gray-500">預算</p>
              <p className="text-lg font-semibold text-gray-700">{formatAmount(trip.budget, trip.currency)}</p>
            </div>
          </div>
          <div className="mt-3">
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 mb-3">
              <div
                className={`h-full rounded-full transition-all ${overBudget ? 'bg-red-500' : 'bg-gray-800'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className={`flex items-center justify-between rounded-xl px-4 py-2.5 ${overBudget ? 'bg-red-50' : 'bg-gray-50'}`}>
              <span className={`text-xs ${overBudget ? 'text-red-400' : 'text-gray-400'}`}>
                {overBudget ? '超支' : '剩餘預算'} · {pct.toFixed(0)}% 已用
              </span>
              <span className={`text-sm font-bold ${overBudget ? 'text-red-600' : 'text-gray-900'}`}>
                {overBudget ? '+' : ''}{formatAmount(Math.abs(remaining), trip.currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Trip stats */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: isDaily ? '本月天數' : '旅遊天數', value: `第 ${elapsed} 天`, sub: `剩 ${daysLeft} 天` },
            { label: '日均消費', value: formatAmount(dailyAvg, trip.currency), sub: isTWDTrip ? '' : formatAmount(dailyAvgTWD, 'TWD') },
            { label: '每日預算', value: daysLeft > 0 ? formatAmount(dailyBudget, trip.currency) : '-', sub: daysLeft > 0 && !isTWDTrip ? formatAmount(dailyBudgetTWD, 'TWD') : '' },
          ].map(({ label, value, sub }) => (
            <div key={label} className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-gray-100">
              <p className="text-xs text-gray-500">{label}</p>
              <p className="mt-1 text-sm font-bold text-gray-900 leading-tight">{value}</p>
              <p className="text-xs text-gray-400">{sub}</p>
            </div>
          ))}
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-3">
          <Link href="/scan"
            className="flex items-center gap-3 rounded-2xl bg-red-600 p-4 text-white shadow-sm hover:bg-red-700 transition active:scale-95">
            <span className="text-2xl">📷</span>
            <div>
              <p className="font-semibold">掃描收據</p>
              <p className="text-xs text-red-200">用 AI 辨識</p>
            </div>
          </Link>
          <Link href="/add"
            className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-100 hover:bg-gray-50 transition active:scale-95">
            <span className="text-2xl">✏️</span>
            <div>
              <p className="font-semibold text-gray-900">手動新增</p>
              <p className="text-xs text-gray-400">快速記帳</p>
            </div>
          </Link>
        </div>

        {/* Recent */}
        {loading ? (
          <div className="text-center text-sm text-gray-400 py-4">載入中...</div>
        ) : error ? (
          <div className="rounded-2xl bg-white py-8 text-center shadow-sm ring-1 ring-gray-100">
            <p className="text-2xl">⚠️</p>
            <p className="mt-2 text-sm text-gray-500">{error}</p>
            <button onClick={refresh}
              className="mt-3 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 transition">
              重試
            </button>
          </div>
        ) : recent.length > 0 ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-700">最近消費</h2>
              <Link href="/history" className="text-xs text-red-600 font-medium">查看全部</Link>
            </div>
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100 divide-y divide-gray-50">
              {recent.map(e => (
                <div key={e.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <p className="truncate text-sm font-medium text-gray-800">{e.storeName}</p>
                    <div className="mt-0.5 flex items-center gap-2">
                      <CategoryBadge category={e.category} />
                      <span className="text-xs text-gray-400">{e.paidBy}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold text-gray-900">{formatAmount(e.amountJPY, e.currency ?? trip.currency)}</p>
                    <p className="text-xs text-gray-400">{formatDate(e.date)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-white py-10 text-center shadow-sm ring-1 ring-gray-100">
            <p className="text-3xl">🧾</p>
            <p className="mt-2 text-sm text-gray-500">還沒有消費紀錄</p>
            <p className="text-xs text-gray-400 mt-1">點擊掃描或手動新增</p>
          </div>
        )}
      </div>
    </PageShell>
  )
}
