# Japan Tracker

日本旅遊花費追蹤 PWA。掃描收據 AI 自動辨識、雙幣別輸入、信用卡手續費試算，資料存在 Google Sheets。

**Live：** https://japan-tracker.vercel.app

---

## 功能

- **📷 掃描收據**：上傳或拍攝收據，Gemini 2.5 Flash 自動辨識店名、金額、品項、日期
- **✏️ 手動新增**：直接輸入，支援日幣（JPY）/ 台幣（TWD）切換，即時換算
- **💳 信用卡試算**：選卡後即時預算手續費與回饋，計算預估帳單扣款
- **📊 消費統計**：類別圓餅圖、每日趨勢、個人分帳、付款方式分布；點類別直接跳轉明細
- **🔍 搜尋與篩選**：依店名搜尋、依類別／付款人／付款方式篩選
- **🧳 多旅程管理**：切換旅程、設定預算、追蹤剩餘天數與每日預算
- **💾 備份還原**：設定匯出為 JSON，支援匯入還原
- **PWA**：可加到主畫面，離線瀏覽紀錄

---

## 技術架構

| 層 | 技術 |
|---|---|
| 前端 | Next.js 16 App Router · TypeScript · Tailwind CSS v4 · PWA (IndexedDB + Service Worker) |
| AI | Gemini 2.5 Flash (`v1beta`, `thinkingBudget: 0`) — OCR + AI 標題 |
| 後端 | Google Apps Script (GAS) — 讀寫 Google Sheets |
| 部署 | Vercel |

---

## 環境變數

Vercel 或本地 `.env.local` 設定：

```
GEMINI_API_KEY=        # Google AI Studio API 金鑰
GAS_ENDPOINT=          # GAS Web App URL
GAS_SECRET_TOKEN=      # GAS 端驗證 token（與 Code.gs 的 SECRET_TOKEN 相同）
ACCESS_CODE=           # 前端存取密碼（使用者在設定頁輸入）
```

> 以上均為伺服器端機密，不會暴露給前端。

---

## 本地開發

```bash
npm install
npm run dev
```

> **注意**：若路徑含中文字元（如桌面），Turbopack 會 panic crash。改用 `npm run dev -- --no-turbo` 或搬到純英文路徑。

---

## GAS 後端

資料存在 Google Sheets，透過 GAS Web App 讀寫。

```bash
cd gas
npm install -g @google/clasp   # 若未安裝
clasp login
clasp push --force
clasp deploy --deploymentId <ID> --description "版本說明"
```

Schema 為 header-driven，新增欄位只需在 `NEW_COLUMNS` 加入，`getSheet()` 會自動補欄。

---

## 部署

推送到 `master` 分支後 Vercel 自動部署。GAS Web App URL 固定，不需更新環境變數。

---

## 專案結構

```
app/
  page.tsx          # 首頁（今日花費、預算、快速操作）
  scan/             # 掃描收據 + 手動新增
  history/          # 消費紀錄（搜尋、篩選、編輯、刪除）
  stats/            # 消費統計（圖表、分類、分帳）
  settings/         # 設定（旅程、匯率、信用卡、成員、備份）
  api/ocr/          # Gemini OCR API route
  api/expenses/     # GAS proxy API route
lib/
  types.ts          # 型別定義
  currency.ts       # 幣別換算、信用卡計算
  utils.ts          # 格式化工具
  gas.ts            # GAS API 呼叫
  settings.ts       # localStorage 設定管理
  useExpenses.ts    # 費用快取 hook
gas/
  Code.gs           # GAS 主程式（header-driven CRUD）
```
