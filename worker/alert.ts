// 太久沒更新的警報（2026-12-03）：每天一次（wrangler.jsonc triggers.crons）看每家連鎖最新一次抓取時間，超過 STALE_HOURS 就寄信。
// 放 Worker 是因為爬蟲那台自己掛了沒辦法自己喊（11-23 Mac mini 斷網後排程卡住，紅超黃超 10 天沒更新沒人知道）。
// 寄信走 Resend（跟爬蟲的報告信同一把）：`wrangler secret put RESEND_API_KEY`、`wrangler secret put ALERT_EMAIL_TO`；沒設就只回結果不寄。
import type { Env } from './env'

export const STALE_HOURS = 36

export async function staleCheck(env: Env, o: { send: boolean; hours?: number }) {
  const limit = o.hours || STALE_HOURS   // hours：手動測試用（/ingest/stale-check?send=1&hours=1）
  const { results } = await env.DB.prepare('select chain_id as chain, max(last_fetched_at) as newest, count(*) as stores from stores where last_fetched_at is not null group by chain_id').all<{ chain: string; newest: string; stores: number }>()
  const now = Date.now()
  const chains = results.map((r) => ({ ...r, hours: Math.round((now - new Date(r.newest).getTime()) / 3600000) }))
  const stale = chains.filter((r) => r.hours >= limit)
  let sent = false
  if (o.send && stale.length && env.RESEND_API_KEY && env.ALERT_EMAIL_TO) {
    const nz = (iso: string) => new Date(iso).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', dateStyle: 'medium', timeStyle: 'short' })
    const lines = stale.map((r) => `${r.chain}：${Math.round(r.hours / 24 * 10) / 10} 天沒更新（最後一次 ${nz(r.newest)} 紐西蘭時間）`)
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: 'KiteWise <onboarding@resend.dev>', to: [env.ALERT_EMAIL_TO], subject: `⚠ KiteWise：${stale.map((r) => r.chain).join('、')} 超過 ${limit} 小時沒更新`,
        text: `${lines.join('\n')}\n\n先看爬蟲那台：排程有沒有卡住（ps 看 run.ts weekly 跑了多久）、網路通不通。\n這封信每天檢查一次，沒恢復就每天寄。`,
      }),
    })
    if (!res.ok) console.error(`[alert] Resend ${res.status} ${(await res.text()).slice(0, 200)}`)
    sent = res.ok
  }
  return { chains, stale: stale.map((r) => r.chain), sent }
}
