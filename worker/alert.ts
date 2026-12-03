// 太久沒更新的警報（2026-12-03）：每天一次（wrangler.jsonc triggers.crons）看每家連鎖最新一次抓取時間，有兩成以上的店超過 STALE_HOURS 沒更新就寄信。
// 放 Worker 是因為爬蟲那台自己掛了沒辦法自己喊（11-23 Mac mini 斷網後排程卡住，紅超黃超 10 天沒更新沒人知道）。
// 寄信走 Resend（跟爬蟲的報告信同一把）：`wrangler secret put RESEND_API_KEY`、`wrangler secret put ALERT_EMAIL_TO`；沒設就只回結果不寄。
import type { Env } from './env'

export const STALE_HOURS = 36
/** 一家連鎖超過這個比例的店落後才寄（綠超平常每天 2–6 家失敗、隔天補上，約 5%） */
export const STALE_SHARE = 0.2

export async function staleCheck(env: Env, o: { send: boolean; hours?: number }) {
  const limit = o.hours || STALE_HOURS   // hours：手動測試用（/ingest/stale-check?send=1&hours=1）
  // 看「幾家店」不看「最新一家」：試點 11 家每天另外抓，只看最新會蓋掉「北島其他 140 家沒人抓」。30 天內抓過的店才算（沒在抓的島不吵）
  const now = Date.now()
  const { results } = await env.DB.prepare('select chain_id as chain, count(*) as stores, sum(last_fetched_at < ?1) as behind, min(last_fetched_at) as oldest, max(last_fetched_at) as newest from stores where last_fetched_at > ?2 group by chain_id')
    .bind(new Date(now - limit * 3600000).toISOString(), new Date(now - 30 * 86400000).toISOString()).all<{ chain: string; stores: number; behind: number; oldest: string; newest: string }>()
  const chains = results
  const stale = chains.filter((r) => r.behind / r.stores > STALE_SHARE)
  let sent = false
  if (o.send && stale.length && env.RESEND_API_KEY && env.ALERT_EMAIL_TO) {
    const nz = (iso: string) => new Date(iso).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', dateStyle: 'medium', timeStyle: 'short' })
    const lines = stale.map((r) => `${r.chain}：${r.behind}／${r.stores} 家超過 ${limit} 小時沒更新（最舊的停在 ${nz(r.oldest)} 紐西蘭時間）`)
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
