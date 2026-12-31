import { NextRequest } from 'next/server'
import { fetchWithTimeout, CURRENCIES } from '@/lib/utils'
import { CATEGORIES, PAYMENT_METHODS, Category, PaymentMethod, Currency, OcrResult } from '@/lib/types'

const CATEGORY_VALUES = CATEGORIES.map(c => c.value)
const CURRENCY_VALUES = CURRENCIES.map(c => c.code)

/** Coerce Gemini's raw output into a safe OcrResult; never trust the model blindly. */
function sanitizeOcr(raw: unknown, fallbackDate: string): OcrResult {
  const r = (raw ?? {}) as Record<string, unknown>
  const amount = Math.round(Number(r.amountJPY))
  const cat = r.category as Category
  const pay = r.paymentMethod as PaymentMethod
  const dateStr = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date)
    ? r.date
    : fallbackDate
  return {
    storeName: typeof r.storeName === 'string' ? r.storeName : '',
    storeNameJa: typeof r.storeNameJa === 'string' ? r.storeNameJa : '',
    items: Array.isArray(r.items) ? r.items : [],
    amountJPY: Number.isFinite(amount) && amount > 0 ? amount : 0,
    taxBreakdown: Array.isArray(r.taxBreakdown) ? r.taxBreakdown : [],
    category: CATEGORY_VALUES.includes(cat) ? cat : '其他',
    paymentMethod: PAYMENT_METHODS.includes(pay) ? pay : '現金',
    date: dateStr,
  }
}

const GEMINI_MODEL = 'gemini-3.1-flash-lite'
const GEMINI_IS_THINKING = false
const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`

function buildSystemPrompt(today: string, currency: Currency) { return `You are a receipt OCR assistant. Analyze this receipt image and extract information.
This receipt's amounts should be read and reported in ${currency} — read the total and item prices as printed on the receipt, treating them as ${currency}.

Return ONLY valid JSON — no markdown, no code blocks, no explanation.

Schema:
{
  "storeName": "store name translated to Traditional Chinese",
  "storeNameJa": "store name in its original printed language (Japanese, English, etc.), exactly as printed",
  "items": [
    {
      "nameTw": "item name in Traditional Chinese",
      "nameJa": "item name in its original printed language, exactly as printed",
      "price": <number, price including tax if 内税>,
      "taxType": "内税" | "外税" | "免税",
      "taxRate": 8 | 10 | null
    }
  ],
  "amountJPY": <total amount paid, integer, in ${currency}>,
  "taxBreakdown": [
    { "rate": 8, "taxable": <amount>, "tax": <tax amount> },
    { "rate": 10, "taxable": <amount>, "tax": <tax amount> }
  ],
  "category": "餐飲" | "交通" | "購物" | "便利商店" | "門票/體驗" | "住宿" | "伴手禮" | "藥品" | "其他",
  "paymentMethod": ${PAYMENT_METHODS.map(m => `"${m}"`).join(' | ')},
  "date": "YYYY-MM-DD"
}

Rules:
- amountJPY = total amount the customer paid (合計 / お会計 / 總計 / 應付金額 etc.), in ${currency}
- taxType/taxRate only apply to a Japanese-style 内税/外税/軽減税率 receipt (8%/10%); for other receipts, use taxType null and omit taxRate, or your best reading of that region's tax if clearly printed
- If date is missing, use today: ${today}
- If store name is unclear, use "不明店家"
- taxBreakdown: only include rates that actually appear on the receipt
- category: use 便利商店 for konbini (7-Eleven, FamilyMart, Lawson, etc.)
- All monetary values must be integers unless the currency conventionally uses decimals (e.g. USD/EUR)` }

// Max base64 length (~1MB encoded ≈ 750KB raw image). Compressed images are far smaller.
const MAX_IMAGE_BASE64 = 1_000_000

export async function POST(req: NextRequest) {
  // Access-code gate: protects this paid endpoint from anonymous abuse.
  const accessCode = process.env.ACCESS_CODE
  if (!accessCode || req.headers.get('x-access-code') !== accessCode) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return Response.json({ error: 'GEMINI_API_KEY not configured' }, { status: 500 })
  }

  let body: { imageBase64: string; mimeType: string; localDate?: string; currency?: string }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const { imageBase64, mimeType } = body
  const fallbackDate = typeof body.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.localDate)
    ? body.localDate
    : new Date().toISOString().slice(0, 10)
  const currency: Currency = CURRENCY_VALUES.includes(body.currency as Currency)
    ? (body.currency as Currency)
    : 'JPY'
  if (!imageBase64) {
    return Response.json({ error: 'imageBase64 is required' }, { status: 400 })
  }
  if (imageBase64.length > MAX_IMAGE_BASE64) {
    return Response.json({ error: '圖片過大，請重新拍攝' }, { status: 413 })
  }

  const payload = {
    contents: [
      {
        parts: [
          { text: buildSystemPrompt(fallbackDate, currency) },
          { inline_data: { mime_type: ['image/jpeg','image/png','image/webp','image/heic','image/heif'].includes(mimeType) ? mimeType : 'image/jpeg', data: imageBase64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      topP: 0.8,
      maxOutputTokens: 2048,
      ...(GEMINI_IS_THINKING ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  }

  try {
    const res = await fetchWithTimeout(`${GEMINI_URL}?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, 20000)

    if (!res.ok) {
      const err = await res.text()
      return Response.json({ error: `Gemini API error: ${err}` }, { status: 502 })
    }

    const data = await res.json()
    // Collect all non-thought text parts first; fall back to thought parts if present
    // (guards against future model switches to thinking-mode variants).
    const parts: Array<{ thought?: boolean; text?: string }> =
      data.candidates?.[0]?.content?.parts ?? []
    const allText: string = [
      ...parts.filter(p => !p.thought && typeof p.text === 'string'),
      ...parts.filter(p =>  p.thought && typeof p.text === 'string'),
    ].map(p => p.text).join('\n')

    // Strip markdown fences, then try to find a JSON object anywhere in the text.
    const stripped = allText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
    const jsonMatch = stripped.match(/\{[\s\S]*\}/)
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonMatch?.[0] ?? stripped)
    } catch {
      return Response.json({ error: '辨識結果格式錯誤，請改用手動輸入' }, { status: 502 })
    }

    return Response.json(sanitizeOcr(parsed, fallbackDate))
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 })
  }
}
