<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useStores } from '../composables/useStores'
import Loading from '../components/Loading.vue'
import { useSpecials } from '../composables/useSpecials'
import { chainClass, chainOf } from '../lib/format'
import { t } from '../composables/useI18n'
import type { RankedStore } from '../composables/useStores'

const router = useRouter()
const { loaded, loading, locating, locateError, coords, query, ranked, selectedIds, islands, loadStores, locate, toggle, preselect } =
  useStores()
const { load } = useSpecials()

const splash = computed(() => locating.value === 'busy' && !selectedIds.value.length)

onMounted(async () => {
  if (!loaded.value) await loadStores()
  if (!coords.value && locating.value === 'idle') await locate()
  if (!selectedIds.value.length) preselect()
})

function subtitle(r: RankedStore): string {
  const bits: string[] = []
  bits.push(r.km == null ? t('stores.unknownDistance') : `${r.km.toFixed(1)} km`)
  if (!r.hasData) bits.push(t('stores.noData'))
  else if (chainOf(r.store.id) === 'newworld') bits.push('Club+')
  return bits.join(' · ')
}

/** 三家超市標籤：點了只列那幾家，可同時點多家；都不點 = 全部。 */
const CHAINS = [
  { id: 'newworld', label: 'New World', cls: 'nw' },
  { id: 'woolworths', label: 'Woolworths', cls: 'ww' },
  { id: 'paknsave', label: "PAK'nSAVE", cls: 'pns' },
] as const
const chains = ref<string[]>([])
function toggleChain(id: string) {
  chains.value = chains.value.includes(id)
    ? chains.value.filter((c) => c !== id)
    : [...chains.value, id]
}
const matchChain = (r: RankedStore) => !chains.value.length || chains.value.includes(r.store.chain_id)

const chosen = computed(() => ranked.value.filter((r) => r.selected))
const candidates = computed(() => ranked.value.filter((r) => !r.selected && matchChain(r)))

/** 一頁 20 家，上一頁／下一頁翻（2026-11-08 使用者要的；以前只列前 20 家、其餘要打鎮名）。搜尋字或超市標籤一變就回第 1 頁。 */
const PAGE = 20
const page = ref(1)
const pages = computed(() => Math.max(1, Math.ceil(candidates.value.length / PAGE)))
const nearby = computed(() => candidates.value.slice((page.value - 1) * PAGE, page.value * PAGE))
const listTop = ref<HTMLElement | null>(null)
watch([query, chains], () => { page.value = 1 })
watch(pages, (n) => { if (page.value > n) page.value = n })
async function goPage(n: number) {
  page.value = Math.min(Math.max(1, n), pages.value)
  await nextTick()
  listTop.value?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

/** LOGO 在 public/brand/（GitHub Pages 的子路徑也要對，所以前面接 BASE_URL） */
const logo = import.meta.env.BASE_URL + 'brand/kitewise-logo-a.svg'

function typeTownInstead() {
  locating.value = 'denied'
}

async function done() {
  await load()
  void router.push('/')
}
</script>

<template>
  <!-- A1 · Locating -->
  <div v-if="splash" class="screen">
    <div class="pad" style="margin-top: 48px">
      <img :src="logo" alt="KiteWise · Spot the specials. Cook smart. Live lighter." style="display: block; width: 100%; height: auto" />
      <div class="sub" style="margin-top: 24px; font-size: 16px; line-height: 1.45">
        {{ t('stores.tagline') }}<br />New World · Woolworths · PAK'nSAVE.
      </div>
    </div>
    <div class="pad" style="margin-top: 58px; display: flex; align-items: center; gap: 18px">
      <svg width="46" height="46" viewBox="0 0 46 46" style="flex: none; color: var(--brand-deep)" class="spin">
        <circle
          cx="23"
          cy="23"
          r="19"
          fill="none"
          stroke="currentColor"
          stroke-width="3"
          stroke-linecap="round"
          stroke-dasharray="86 120"
        />
      </svg>
      <div>
        <div class="h3" style="font-size: 19px">{{ t('stores.locating') }}</div>
      </div>
    </div>
    <div class="pad" style="margin-top: 58px; text-align: center">
      <button class="link" style="border-bottom: 2px solid currentColor" @click="typeTownInstead">
        {{ t('stores.typeTown') }}
      </button>
    </div>
  </div>

  <!-- A2 · Stores -->
  <div v-else class="screen" style="padding-bottom: 120px">
    <div class="pad" style="margin-top: 18px"><div class="h1">{{ t('stores.title') }}</div></div>

    <div class="pad" style="margin-top: 14px; display: flex; gap: 10px">
      <div class="field solid" style="flex: 1">
        <input v-model="query" :placeholder="t('stores.placeholder')" style="flex: 1" />
      </div>
      <button
        style="
          width: 52px;
          height: 52px;
          border-radius: 14px;
          background: var(--brand-deep);
          display: flex;
          align-items: center;
          justify-content: center;
          flex: none;
        "
        :aria-label="t('stores.locating')"
        @click="locate"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#fff"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
          <circle cx="12" cy="10" r="2.6" />
        </svg>
      </button>
    </div>

    <div v-if="locating === 'denied'" class="pad" style="margin-top: 10px">
      <div class="note sub">{{ t(locateError === 'timeout' ? 'stores.timeout' : locateError === 'unavailable' ? 'stores.unavailable' : 'stores.denied') }}</div>
    </div>

    <div v-if="islands.length === 1" class="pad" style="margin-top: 12px">
      <div
        style="
          background: var(--paper-2);
          border-radius: 12px;
          padding: 9px 12px;
          display: flex;
          align-items: center;
          gap: 10px;
        "
      >
        <span class="tag" style="background: var(--brand-deep); color: #fff; height: 22px">
          {{ t('stores.island.' + islands[0]) }}
        </span>
        <span class="sub" style="font-size: 13px">{{ t('stores.islandNote') }}</span>
      </div>
    </div>
    <div v-else-if="islands.length > 1" class="pad" style="margin-top: 12px">
      <div class="note sub" style="font-size: 13px">⚠ {{ t('stores.islandWarn') }}</div>
    </div>

    <div class="pad chips" style="margin-top: 14px">
      <button
        v-for="c in CHAINS"
        :key="c.id"
        class="chip"
        :class="[c.cls, { on: chains.includes(c.id) }]"
        @click="toggleChain(c.id)"
      >
        <span class="dot" :class="c.cls" />{{ c.label }}
      </button>
    </div>

    <div ref="listTop" class="pad hrow" style="margin-top: 16px; margin-bottom: 8px; scroll-margin-top: 12px">
      <div style="font-size: 13px; font-weight: 700; color: var(--ink-2)">
        {{ t('stores.nearestFirst') }}
      </div>
      <div style="font-size: 13px; font-weight: 800">
        {{ t('stores.selected', { n: selectedIds.length }) }}
      </div>
    </div>

    <div class="pad">
      <Loading v-if="loading && !ranked.length" />
      <div v-else-if="!ranked.length" class="empty sub">{{ t('stores.none') }}</div>
      <template v-else>
        <div v-if="chosen.length" class="box">
          <button
            v-for="r in chosen"
            :key="r.store.id"
            class="lrow tap"
            style="height: 66px"
            @click="toggle(r.store.id)"
          >
            <div class="bar" :class="chainClass(r.store.id)" style="height: 38px; align-self: center" />
            <div class="grow">
              <div class="t ell" style="font-size: 16px">{{ r.store.name }}</div>
              <div class="s ell">{{ subtitle(r) }}</div>
            </div>
            <div class="cb on">✓</div>
          </button>
        </div>
        <div v-if="chosen.length" class="sec" style="margin: 16px 0 8px">
          {{ t('stores.nearby') }}
        </div>
        <div class="box">
          <button
            v-for="r in nearby"
            :key="r.store.id"
            class="lrow tap"
            :class="{ 'dim-row': !r.hasData }"
            style="height: 66px"
            :disabled="!r.hasData"
            @click="toggle(r.store.id)"
          >
            <div class="bar" :class="chainClass(r.store.id)" style="height: 38px; align-self: center" />
            <div class="grow">
              <div class="t ell" style="font-size: 16px">{{ r.store.name }}</div>
              <div class="s ell">{{ subtitle(r) }}</div>
            </div>
            <div class="cb" :class="{ off: !r.hasData }">✓</div>
          </button>
        </div>
        <div v-if="pages > 1" style="margin-top: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px">
          <button class="chip" :disabled="page <= 1" :style="{ opacity: page <= 1 ? 0.4 : 1 }" @click="goPage(page - 1)">
            ‹ {{ t('stores.prev') }}
          </button>
          <div class="sub" style="font-size: 13px; font-weight: 700">{{ t('stores.page', { p: page, n: pages }) }}</div>
          <button class="chip" :disabled="page >= pages" :style="{ opacity: page >= pages ? 0.4 : 1 }" @click="goPage(page + 1)">
            {{ t('stores.next') }} ›
          </button>
        </div>
      </template>
      <div class="sub muted" style="margin-top: 8px; font-size: 12.5px">
        {{ t('stores.maxWarn') }}
      </div>
    </div>

    <div
      style="
        position: fixed;
        left: 50%;
        transform: translateX(-50%);
        bottom: 0;
        width: 100%;
        max-width: 480px;
        padding: 12px var(--gutter) calc(20px + env(safe-area-inset-bottom));
        background: var(--card);
        border-top: 1px solid var(--line);
        z-index: 20;
      "
    >
      <button class="btn" style="width: 100%" :disabled="!selectedIds.length" @click="done">
        {{ t('stores.cta') }}
      </button>
    </div>
  </div>
</template>
