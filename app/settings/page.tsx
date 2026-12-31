'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import PageShell from '../components/layout/PageShell'
import { loadSettings, saveSettings } from '@/lib/settings'
import { Trip, CardSetting, Currency, DEFAULT_SETTINGS } from '@/lib/types'
import { today, CURRENCIES, currencySymbol } from '@/lib/utils'
import { pct } from '@/lib/currency'

// Starting point for a newly non-TWD trip's exchange rate — not authoritative,
// just a reasonable default the user overwrites when it matters.
const DEFAULT_EXCHANGE_RATE = 0.22

/**
 * A collapsible settings block (native <details>: no extra state, keyboard/a11y for free).
 * Contents stay mounted when folded, so their inputs still belong to the form and keep
 * their values. `defaultOpen` is only read on first render — pass a value that doesn't
 * change while the user types, or the block would snap shut/open under their fingers.
 */
function Fold({ title, summary, defaultOpen = false, children }: {
  title: string
  summary?: string
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  return (
    <details open={defaultOpen} className="group rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-base font-bold text-gray-800">{title}</span>
          {summary && <span className="mt-0.5 block truncate text-sm text-gray-500">{summary}</span>}
        </span>
        <span className="shrink-0 text-gray-400 transition group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-4 px-5 pb-5">{children}</div>
    </details>
  )
}

export default function SettingsPage() {
  const router = useRouter()
  const [s, setS] = useState(loadSettings())
  const [saved, setSaved] = useState(false)
  const [newPerson, setNewPerson] = useState('')
  // Which ledger cards have 「更多設定」 expanded (folded by default)
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({})
  // Fixed at first render: the 存取密碼 block starts open only if no code exists yet
  const [codeMissingAtLoad] = useState(() => !loadSettings().accessCode)
  const backupRef = useRef<HTMLInputElement>(null)

  function handleExportBackup() {
    const data = loadSettings()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `japan-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function handleImportBackup(file: File) {
    const reader = new FileReader()
    reader.onload = e => {
      try {
        const data = JSON.parse(e.target?.result as string)
        if (!Array.isArray(data.trips) || !Array.isArray(data.people) || !data.trips[0]?.id)
          throw new Error('格式錯誤')
        // Field-level normalization (currency/exchangeRate/budget defaults for older
        // backups) happens in loadSettings()'s migration, which runs on the reload below.
        saveSettings({ ...DEFAULT_SETTINGS, ...data })
        if (confirm('還原成功，重新整理頁面套用設定？')) window.location.reload()
      } catch {
        alert('還原失敗：請確認為本 App 匯出的備份檔案')
      }
    }
    reader.readAsText(file)
  }

  function update<K extends keyof typeof s>(k: K, v: typeof s[K]) {
    setS(prev => ({ ...prev, [k]: v }))
    setSaved(false)
  }

  /* ── Trips ── */
  function updateTrip(id: string, patch: Partial<Trip>) {
    setS(prev => ({ ...prev, trips: prev.trips.map(t => t.id === id ? { ...t, ...patch } : t) }))
    setSaved(false)
  }
  function setTripCurrency(id: string, currency: Currency) {
    const t = s.trips.find(x => x.id === id)
    updateTrip(id, {
      currency,
      // Switching to TWD: the trip's own currency is now TWD, so its "exchange rate
      // to TWD" is definitionally 1 — no conversion, no drift.
      // Switching away from TWD: exchangeRate was pinned at 1 while it was TWD, which
      // is meaningless for any other currency — fall back to a sane default instead
      // of carrying the 1 forward (1 is truthy, so `??`/`||` alone won't catch this).
      exchangeRate: currency === 'TWD' ? 1
        : (t?.currency === 'TWD' || !t?.exchangeRate) ? DEFAULT_EXCHANGE_RATE : t.exchangeRate,
    })
  }
  function addTrip() {
    const id = 'trip-' + Date.now()
    const last = s.trips[s.trips.length - 1]
    // A new trip needs its dates set right away, so show 「更多設定」 for it.
    setOpenCards(p => ({ ...p, [id]: true }))
    setS(prev => ({
      ...prev,
      trips: [...prev.trips, {
        id, name: '新旅程', kind: 'travel' as const, startDate: last?.startDate ?? today(), tripDays: 5,
        budget: 100000, currency: 'JPY',
        exchangeRate: (last && last.currency !== 'TWD' && last.exchangeRate) ? last.exchangeRate : DEFAULT_EXCHANGE_RATE,
      }],
      activeTripId: id,
      monthOffset: 0,
    }))
    setSaved(false)
  }
  /** A daily ledger: always the current calendar month, TWD by default, no dates to manage. */
  function addDailyLedger() {
    const id = 'trip-' + Date.now()
    setS(prev => ({
      ...prev,
      trips: [...prev.trips, {
        id, name: '日常帳本', kind: 'daily' as const, startDate: today(), tripDays: 30,
        budget: 30000, currency: 'TWD' as Currency, exchangeRate: 1,
      }],
      activeTripId: id,
      monthOffset: 0,
    }))
    setSaved(false)
  }
  function setTripKind(id: string, kind: 'travel' | 'daily') {
    updateTrip(id, { kind })
    // The month being viewed only means something for a daily ledger.
    setS(prev => ({ ...prev, monthOffset: 0 }))
  }
  function setActiveTrip(id: string) {
    // Switching ledgers always lands on "this month" for a daily one.
    setS(prev => ({ ...prev, activeTripId: id, monthOffset: 0 }))
    setSaved(false)
  }
  function removeTrip(id: string) {
    if (s.trips.length <= 1) return
    if (!confirm('刪除這個旅程？（消費紀錄不會被刪除，只是不再歸於此旅程）')) return
    setS(prev => {
      const trips = prev.trips.filter(t => t.id !== id)
      const activeTripId = prev.activeTripId === id ? trips[0].id : prev.activeTripId
      return { ...prev, trips, activeTripId }
    })
    setSaved(false)
  }

  function addPerson() {
    const name = newPerson.trim()
    if (!name || s.people.includes(name)) return
    update('people', [...s.people, name])
    setNewPerson('')
  }
  function removePerson(name: string) {
    if (s.people.length <= 1) return
    // If the removed person was "me", clear it — otherwise `me` would point at nobody.
    setS(prev => ({
      ...prev,
      people: prev.people.filter(p => p !== name),
      ...(prev.me === name ? { me: undefined, viewMine: false } : {}),
    }))
    setSaved(false)
  }
  function renamePerson(idx: number, val: string) {
    // Keep `me` pointing at the same person when their name is edited.
    setS(prev => {
      const people = [...prev.people]
      const old = people[idx]
      people[idx] = val
      return { ...prev, people, ...(prev.me === old ? { me: val } : {}) }
    })
    setSaved(false)
  }
  function chooseMe(name: string) {
    // Tapping the current choice again un-sets it (and turns the filtered view off).
    setS(prev => prev.me === name
      ? { ...prev, me: undefined, viewMine: false }
      : { ...prev, me: name })
    setSaved(false)
  }

  /* ── Credit cards ── */
  function updateCard(id: string, patch: Partial<CardSetting>) {
    setS(prev => ({ ...prev, cardSettings: prev.cardSettings.map(c => c.id === id ? { ...c, ...patch } : c) }))
    setSaved(false)
  }
  function addCard() {
    const id = 'card-' + Date.now()
    setS(prev => ({ ...prev, cardSettings: [...prev.cardSettings, { id, name: '新卡片', feeRate: 0, cashbackRate: 0 }] }))
    setSaved(false)
  }
  function removeCard(id: string) {
    if (!confirm('刪除這張卡片？')) return
    setS(prev => ({ ...prev, cardSettings: prev.cardSettings.filter(c => c.id !== id) }))
    setSaved(false)
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const trips = s.trips.map(t => ({
      ...t,
      name: t.name.trim() || '旅程',
      tripDays: Math.min(60, Math.max(1, t.tripDays || 1)),
      budget: Math.max(0, t.budget || 0),
      exchangeRate: t.currency === 'TWD' ? 1 : Math.max(0.001, t.exchangeRate || 0.001),
    }))
    const cardSettings = s.cardSettings.map(c => ({
      ...c,
      name: c.name.trim() || '信用卡',
      feeRate: Math.max(0, c.feeRate || 0),
      cashbackRate: Math.max(0, c.cashbackRate || 0),
    }))
    const final = { ...s, trips, cardSettings }
    setS(final)
    saveSettings(final)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <PageShell title="設定">
      <form onSubmit={handleSave} className="space-y-5 px-4">

        {/* This device's owner — per phone, so each family member sets their own. Most-used, so first. */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-3">
          <h2 className="text-base font-bold text-gray-800">🙋 我是誰（這支手機）</h2>
          <p className="text-sm text-gray-500 leading-relaxed">
            選好之後，記帳時付款人會自動帶入你，不用每次改。這個設定只存在這支手機。
          </p>
          <div className="flex flex-wrap gap-2">
            {s.people.map(p => (
              <button key={p} type="button" onClick={() => chooseMe(p)}
                className={`rounded-xl border-2 px-5 py-2.5 text-sm font-semibold transition-all ${
                  s.me === p
                    ? 'border-red-500 bg-red-50 text-red-700'
                    : 'border-gray-100 bg-gray-50 text-gray-600 hover:border-gray-200'
                }`}>
                {p}
              </button>
            ))}
          </div>
          {s.me && (
            <label className="flex items-start gap-3 text-sm text-gray-700">
              <input type="checkbox" checked={!!s.viewMine}
                onChange={e => update('viewMine', e.target.checked)} className="mt-1 h-5 w-5" />
              <span>
                只顯示我的消費
                <span className="block text-sm text-gray-500">
                  首頁、紀錄、統計、回顧都只計算「{s.me}」付的款，預算也只跟自己比。
                </span>
              </span>
            </label>
          )}
        </section>

        {/* Ledgers (trips) */}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 space-y-4">
          <h2 className="text-base font-bold text-gray-800">🧳 旅程 / 帳本</h2>
          <p className="text-sm text-gray-500 leading-relaxed -mt-2">
            總覽 / 紀錄 / 統計只顯示「目前帳本」的消費。<b>旅遊</b>帳本自己設日期範圍；
            <b>日常</b>帳本會自動使用當月（每月 1 日到月底），月份換了自動換新。
          </p>

          {s.trips.map(t => {
            const active = t.id === s.activeTripId
            const isTWD = t.currency === 'TWD'
            const isDaily = t.kind === 'daily'
            const open = !!openCards[t.id]
            // One-line recap of the settings tucked under 「更多設定」
            const recap = [
              isDaily ? '每月自動' : `${t.startDate.slice(5).replace('-', '/')} 起 ${t.tripDays} 天`,
              t.currency,
              isTWD ? '' : `匯率 ${t.exchangeRate}`,
            ].filter(Boolean).join(' · ')
            return (
              <div key={t.id} className={`rounded-xl border-2 p-3 space-y-3 ${active ? 'border-red-300 bg-red-50/40' : 'border-gray-100'}`}>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setActiveTrip(t.id)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                      active ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-500'
                    }`}>
                    {active ? '● 目前' : '設為目前'}
                  </button>
                  <input value={t.name} onChange={e => updateTrip(t.id, { name: e.target.value })}
                    placeholder="帳本名稱" className="input min-w-0 flex-1" />
                  {s.trips.length > 1 && (
                    <button type="button" onClick={() => removeTrip(t.id)} aria-label="刪除這本帳本"
                      className="shrink-0 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-400 hover:border-red-200 hover:text-red-500 transition">
                      🗑
                    </button>
                  )}
                </div>

                <div className="flex w-fit rounded-lg border border-gray-200 p-0.5 text-sm">
                  {([['travel', '旅遊'], ['daily', '日常（自動當月）']] as const).map(([k, label]) => (
                    <button key={k} type="button" onClick={() => setTripKind(t.id, k)}
                      className={`rounded-md px-3 py-1.5 font-medium transition ${
                        (isDaily ? 'daily' : 'travel') === k ? 'bg-red-600 text-white' : 'text-gray-500'
                      }`}>
                      {label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="label">預算（{t.currency}）</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{currencySymbol(t.currency)}</span>
                    <input type="number" inputMode="numeric" min="0" value={t.budget || ''}
                      onChange={e => updateTrip(t.id, { budget: e.target.value === '' ? 0 : parseInt(e.target.value) || 0 })}
                      className="input pl-12" />
                  </div>
                </div>

                <button type="button" onClick={() => setOpenCards(p => ({ ...p, [t.id]: !open }))}
                  aria-expanded={open}
                  className="flex w-full items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2.5 text-left text-sm text-gray-600">
                  <span><span className="font-medium text-gray-700">更多設定</span>　{recap}</span>
                  <span className="text-gray-400">{open ? '▴' : '▾'}</span>
                </button>

                {open && (
                  <div className="space-y-3">
                    {isDaily ? (
                      <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">
                        自動使用當月 1 日到月底，不用設定日期。預算每月沿用。
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="label">開始日期</label>
                          <input type="date" value={t.startDate}
                            onChange={e => updateTrip(t.id, { startDate: e.target.value })} className="input" />
                        </div>
                        <div>
                          <label className="label">天數</label>
                          <input type="number" inputMode="numeric" min="1" max="60" value={t.tripDays || ''}
                            onChange={e => updateTrip(t.id, { tripDays: e.target.value === '' ? 0 : parseInt(e.target.value) || 0 })}
                            className="input" />
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="label">幣別</label>
                        <select value={t.currency} onChange={e => setTripCurrency(t.id, e.target.value as Currency)}
                          className="input">
                          {CURRENCIES.map(c => (
                            <option key={c.code} value={c.code}>{c.code}（{c.symbol}）</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">匯率（→ TWD）</label>
                        <input type="number" inputMode="decimal" step="0.001" min="0.001"
                          value={isTWD ? 1 : (t.exchangeRate || '')}
                          disabled={isTWD}
                          onChange={e => updateTrip(t.id, { exchangeRate: parseFloat(e.target.value) || 0 })}
                          className="input disabled:bg-gray-50 disabled:text-gray-400" />
                      </div>
                    </div>
                    {isTWD && <p className="-mt-1 text-sm text-gray-500">本幣記帳，無須換算</p>}
                  </div>
                )}
              </div>
            )
          })}

          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={addTrip}
              className="rounded-xl border-2 border-dashed border-gray-200 py-3 text-sm font-semibold text-gray-500 hover:border-gray-300 transition">
              + 新增旅程
            </button>
            <button type="button" onClick={addDailyLedger}
              className="rounded-xl border-2 border-dashed border-gray-200 py-3 text-sm font-semibold text-gray-500 hover:border-gray-300 transition">
              + 新增日常帳本
            </button>
          </div>
        </section>

        {/* Less-frequent settings: folded, each with a one-line summary */}
        <Fold title="👤 付款人名單" summary={`${s.people.length} 人：${s.people.join('、')}`}>
          <div className="space-y-2">
            {s.people.map((person, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input type="text" value={person} onChange={e => renamePerson(idx, e.target.value)} className="input min-w-0 flex-1" />
                <button type="button" onClick={() => removePerson(person)} disabled={s.people.length <= 1}
                  aria-label={`移除 ${person}`}
                  className="shrink-0 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-400 hover:border-red-200 hover:text-red-500 disabled:opacity-30 transition">
                  ✕
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input type="text" value={newPerson} onChange={e => setNewPerson(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPerson() } }}
              placeholder="新增旅伴名稱" className="input min-w-0 flex-1" />
            <button type="button" onClick={addPerson} disabled={!newPerson.trim()}
              className="shrink-0 rounded-xl bg-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-200 disabled:opacity-30 transition">
              新增
            </button>
          </div>
        </Fold>

        <Fold title="💳 信用卡"
          summary={s.cardSettings.length ? `${s.cardSettings.length} 張：${s.cardSettings.map(c => c.name).join('、')}` : '尚未設定'}>
          <p className="text-sm text-gray-500 leading-relaxed">
            設定海外刷卡手續費與回饋比例，記帳選「信用卡」時會即時算出預估帳單扣款。
          </p>
          {s.cardSettings.map(card => (
            <div key={card.id} className="rounded-xl border-2 border-gray-100 p-3 space-y-3">
              <div className="flex items-center gap-2">
                <input value={card.name} onChange={e => updateCard(card.id, { name: e.target.value })}
                  placeholder="卡片名稱" className="input min-w-0 flex-1" />
                <button type="button" onClick={() => removeCard(card.id)} aria-label="刪除這張卡片"
                  className="shrink-0 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-400 hover:border-red-200 hover:text-red-500 transition">
                  🗑
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">手續費 %</label>
                  <input type="number" inputMode="decimal" step="0.1" min="0" value={pct(card.feeRate)}
                    onChange={e => updateCard(card.id, { feeRate: (parseFloat(e.target.value) || 0) / 100 })}
                    className="input" />
                </div>
                <div>
                  <label className="label">回饋 %</label>
                  <input type="number" inputMode="decimal" step="0.1" min="0" value={pct(card.cashbackRate)}
                    onChange={e => updateCard(card.id, { cashbackRate: (parseFloat(e.target.value) || 0) / 100 })}
                    className="input" />
                </div>
              </div>
            </div>
          ))}
          <button type="button" onClick={addCard}
            className="w-full rounded-xl border-2 border-dashed border-gray-200 py-3 text-sm font-semibold text-gray-500 hover:border-gray-300 transition">
            + 新增信用卡
          </button>
        </Fold>

        {/* Open by default only while no code is set yet, so first-time setup can't miss it */}
        <Fold title="🔒 存取密碼" summary={s.accessCode ? '已設定' : '尚未設定，請先輸入'} defaultOpen={codeMissingAtLoad}>
          <input type="password" value={s.accessCode} onChange={e => update('accessCode', e.target.value)}
            placeholder="輸入與伺服器相同的密碼" className="input" autoComplete="current-password" />
          <p className="text-sm text-gray-500 leading-relaxed">
            此密碼用於保護收據掃描與資料讀取。請輸入與部署環境變數 <code className="text-gray-600">ACCESS_CODE</code> 相同的字串。每個人都要在自己的手機輸入同一組密碼。
          </p>
        </Fold>

        <Fold title="💾 備份與還原" summary="匯出／匯入設定（不含消費紀錄）">
          <p className="text-sm text-gray-500 leading-relaxed">
            備份旅程、匯率、成員、信用卡等設定。要把設定複製到家人的手機，也是用這裡。
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={handleExportBackup}
              className="flex-1 rounded-xl bg-gray-100 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-200 transition">
              📥 匯出備份
            </button>
            <button type="button" onClick={() => backupRef.current?.click()}
              className="flex-1 rounded-xl border border-gray-200 py-3 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition">
              📤 匯入還原
            </button>
          </div>
          <input ref={backupRef} type="file" accept=".json" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleImportBackup(f); e.target.value = '' }} />
        </Fold>

        <button type="submit"
          className={`w-full rounded-2xl py-4 text-base font-semibold text-white shadow-sm transition active:scale-95 ${
            saved ? 'bg-green-600' : 'bg-red-600 hover:bg-red-700'
          }`}>
          {saved ? '✅ 已儲存' : '儲存設定'}
        </button>

        <button type="button" onClick={() => router.back()}
          className="w-full rounded-2xl border border-gray-200 py-4 text-base font-semibold text-gray-600 hover:bg-gray-50 transition">
          返回
        </button>
      </form>
    </PageShell>
  )
}
