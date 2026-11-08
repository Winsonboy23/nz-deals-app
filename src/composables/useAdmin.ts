// 後台守門（docs/admin-spec.md §1）：email 在 admins 表裡的人才進得去。
// admins 的 RLS 只有 is_admin() 過得了，所以「查得到自己那列」＝ 管理員；查不到（或沒登入）就不是。
import { ref, watch } from 'vue'
import { supabase } from '../lib/supabase'
import { useAuth } from './useAuth'
import { useD1 } from '../lib/api'
import { adminGet } from '../lib/adminApi'

/** null = 還在查（登入狀態還沒回來也算），true / false = 查完了 */
const isAdmin = ref<boolean | null>(null)
let started = false

export function useAdmin() {
  const { user, ready, admin } = useAuth()
  if (!started) {
    started = true
    // 階段 5（docs/stage5-contract.md）：d1 時問 Worker。正式站是 Cloudflare Access 先擋、Worker 再驗 email 在 admins；
    // 本機（沒設 Access）是 kw_session + admins。跟 Supabase 登入狀態無關，所以不等 ready。
    if (useD1()) {
      // 2026-11-08：只有真的在後台（/admin 或 #/admin）才問 /admin/api/me。正式站那段被 Access 擋，沒 Access 登入的人 fetch 會失敗、
      // adminApi 再把整頁踢去 /admin 的 Access 登入頁——以前「我的」頁對每個人都這樣問，所有訪客一點「我的」就被踢去「Log in to KiteWise 後台」。
      // 其他頁（「我的」的後台入口）改看 /auth/me 回的 admin（kw_session 的 email 在不在 admins），完全不碰 Access。
      const inAdmin = location.pathname.replace(/\/$/, '') === '/admin' || location.hash.startsWith('#/admin')
      if (inAdmin) {
        void adminGet<{ admin: boolean }>('/me').then((r) => { isAdmin.value = !!r.admin }).catch(() => { isAdmin.value = false })
      } else {
        watch([ready, admin], () => { if (ready.value) isAdmin.value = admin.value }, { immediate: true })
      }
      return { isAdmin }
    }
    watch(
      [ready, user],
      async () => {
        if (!ready.value) return
        const email = user.value?.email
        if (!email) {
          isAdmin.value = false
          return
        }
        const { data } = await supabase.from('admins').select('email').eq('email', email).limit(1)
        isAdmin.value = !!data?.length
      },
      { immediate: true },
    )
  }
  return { isAdmin }
}
