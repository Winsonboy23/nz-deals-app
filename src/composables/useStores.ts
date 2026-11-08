import { computed, ref, shallowRef } from 'vue'
import { supabase } from '../lib/supabase'
import { apiGet, useD1 } from '../lib/api'
import { readCache, writeCache } from '../lib/cache'
import pilotStores from '../data/pilot-stores.json'
import { haversineKm, islandOf } from '../lib/geo'
import { chainOf } from '../lib/format'
import type { Store } from '../lib/types'

/** 每家超市只能選一間（2026-09-08 決定，原本最多 5 間隨便選），所以上限就是三家。 */
export const MAX_STORES = 3

/** 同一家出現第二間就丟掉，順序照舊。舊資料（裝置或帳號裡存了兩間 Woolworths）靠這個清。 */
export function onePerChain(ids: string[]): string[] {
  const seen = new Set<string>()
  return ids.filter((id) => {
    const c = chainOf(id)
    if (seen.has(c)) return false
    seen.add(c)
    return true
  })
}

export interface RankedStore {
  store: Store
  km: number | null
  hasData: boolean
  island: 'NI' | 'SI' | null
  selected: boolean
}

/** 目前只開北島（南島還沒抓，2026-09-07）。南島開了把 'SI' 加回來就好。 */
const SHOW_ISLANDS = new Set<'NI' | 'SI'>(['NI'])
/** 2026-09-10：只爬 Hawke's Bay 11 家（每天兩次），選店頁只列這些。名單跟 data/stores-pilot.json 同步；清空這份 JSON 就回到列全部。
 *  2026-10-30 第 7 階段：紅超黃超北島全部每天爬一次（Mac mini nz.deals.ni-foodstuffs），所以這兩家列整個北島；綠超一家要 5 分鐘還沒擴，仍只列試點那 4 家。 */
const PILOT = new Set<string>(pilotStores as string[])
const PILOT_ONLY_CHAINS = new Set(['woolworths'])
const onlyShown = (list: Store[]): Store[] =>
  list.filter((s) => {
    const i = islandOf(s.region)
    if (!i || !SHOW_ISLANDS.has(i)) return false
    return PILOT.size === 0 || !PILOT_ONLY_CHAINS.has(chainOf(s.id)) || PILOT.has(s.id)
  })

const all = shallowRef<Store[]>(onlyShown(readCache<Store[]>('stores') ?? []))
const loading = ref(false)
const loaded = ref(all.value.length > 0)
const selectedIds = ref<string[]>(onePerChain(readCache<string[]>('selected') ?? []))
const coords = ref<{ lat: number; lng: number } | null>(readCache('coords'))
const query = ref('')
const locating = ref<'idle' | 'busy' | 'ok' | 'denied'>(coords.value ? 'ok' : 'idle')
/** 定位失敗的原因（locating === 'denied' 時看）：denied＝使用者拒絕或瀏覽器沒開、unavailable＝裝置的定位服務關著、timeout＝等太久沒回 */
const locateError = ref<'denied' | 'unavailable' | 'timeout' | null>(null)

async function loadStores(): Promise<void> {
  if (loading.value) return
  loading.value = true
  const { data, error } = useD1()
    ? await apiGet<Store[]>('/api/stores').then((d) => ({ data: d, error: d ? null : 'api' }))   // 階段 3：D1 的 stores（形狀一樣）
    : await supabase
      .from('stores')
      .select('id,chain_id,store_id,name,region,lat,lng,online_shopping,last_fetched_at')
      .order('name')
  loading.value = false
  if (error || !data) return
  all.value = onlyShown(data as Store[])
  loaded.value = true
  writeCache('stores', data)
}

function locate(): Promise<void> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      locating.value = 'denied'
      locateError.value = 'denied'
      return resolve()
    }
    locating.value = 'busy'
    locateError.value = null
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        coords.value = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        writeCache('coords', coords.value)
        locating.value = 'ok'
        resolve()
      },
      (err) => {
        // 1 = PERMISSION_DENIED、2 = POSITION_UNAVAILABLE、3 = TIMEOUT。
        // 以前 timeout 8 秒：Safari／Firefox 連「等使用者按允許」的時間都算進去，按了允許回來早就逾時，
        // 座標永遠是空的、每家店都「距離未知」（2026-11-08 使用者回報）。拉到 30 秒，開場畫面本來就有「改用鎮名搜尋」可以跳過。
        locateError.value = err.code === 3 ? 'timeout' : err.code === 2 ? 'unavailable' : 'denied'
        locating.value = 'denied'
        resolve()
      },
      { timeout: 30000, maximumAge: 1000 * 60 * 30 },
    )
  })
}

function hasData(s: Store): boolean {
  return s.online_shopping !== false && !!s.last_fetched_at
}

/** Nearest first; stores with no coordinates are listed after every store with a distance. */
const ranked = computed<RankedStore[]>(() => {
  const q = query.value.trim().toLowerCase()
  const rows = all.value
    .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.region ?? '').toLowerCase() === q)
    .map((s) => ({
      store: s,
      km:
        coords.value && s.lat != null && s.lng != null
          ? haversineKm(coords.value, { lat: s.lat, lng: s.lng })
          : null,
      hasData: hasData(s),
      island: islandOf(s.region),
      selected: selectedIds.value.includes(s.id),
    }))
  rows.sort((a, b) => {
    if (a.km == null && b.km == null) return a.store.name.localeCompare(b.store.name)
    if (a.km == null) return 1
    if (b.km == null) return -1
    return a.km - b.km
  })
  return rows
})

const selectedStores = computed<Store[]>(() =>
  selectedIds.value
    .map((id) => all.value.find((s) => s.id === id))
    .filter((s): s is Store => !!s),
)

const islands = computed<Array<'NI' | 'SI'>>(() => {
  const set = new Set<'NI' | 'SI'>()
  for (const s of selectedStores.value) {
    const i = islandOf(s.region)
    if (i) set.add(i)
  }
  return [...set]
})

function persist(): void {
  writeCache('selected', selectedIds.value)
}

function toggle(id: string): void {
  const cur = selectedIds.value
  if (cur.includes(id)) selectedIds.value = cur.filter((x) => x !== id)
  else {
    // 同一家已經選了一間 → 原位換掉；還沒有 → 加在最後
    const i = cur.findIndex((x) => chainOf(x) === chainOf(id))
    selectedIds.value = i >= 0 ? cur.map((x, j) => (j === i ? id : x)) : [...cur, id]
  }
  persist()
}

/** Pre-tick the nearest store of each chain that has data, one per chain. */
function preselect(): void {
  if (selectedIds.value.length) return
  const picked: string[] = []
  const seen = new Set<string>()
  for (const r of ranked.value) {
    if (!r.hasData || seen.has(r.store.chain_id)) continue
    seen.add(r.store.chain_id)
    picked.push(r.store.id)
    if (picked.length >= MAX_STORES) break
  }
  selectedIds.value = picked
  persist()
}

export function useStores() {
  return {
    all,
    loaded,
    loading,
    locating,
    locateError,
    coords,
    query,
    ranked,
    selectedIds,
    selectedStores,
    islands,
    loadStores,
    locate,
    toggle,
    preselect,
    hasData,
  }
}
