import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import packageJson from '../package.json?raw'
import {
  GC_TIME,
  STALE_TIME,
  clearCache,
  createQueryClient,
  invalidateCategories,
  invalidateFixedCosts,
  invalidateTransactions,
  keys,
} from './cache'

// 各キーにデータを入れた状態を作り、無効になったキー(=次に使うとき読み直されるもの)を返す
function setup() {
  const qc = createQueryClient()
  const all: Record<string, readonly unknown[]> = {
    categories: keys.categories,
    fixedCosts: keys.fixedCosts,
    recent: keys.recent,
    'tx 2026-10': keys.monthTransactions('2026-10'),
    'schedule 2026-10': keys.monthSchedule('2026-10'),
    'tx 2026-11': keys.monthTransactions('2026-11'),
    'schedule 2026-11': keys.monthSchedule('2026-11'),
    'tx 2026-12': keys.monthTransactions('2026-12'),
    'schedule 2026-12': keys.monthSchedule('2026-12'),
    'subscription 2026': keys.subscription(2026),
  }
  for (const key of Object.values(all)) qc.setQueryData(key, [])
  const invalidated = () =>
    Object.entries(all)
      .filter(([, key]) => qc.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
  return { qc, invalidated }
}

describe('設定', () => {
  it('30秒は同じデータを読み直さず、30分はメモリに残し、失敗は1回だけ再試行する', () => {
    const defaults = createQueryClient().getDefaultOptions().queries
    expect(STALE_TIME).toBe(30_000)
    expect(GC_TIME).toBe(30 * 60_000)
    expect(defaults).toMatchObject({ staleTime: 30_000, gcTime: 1_800_000, retry: 1 })
  })

  it('前面に戻ったときは、新しさに関わらず読み直す(MCPでの変更をすぐ反映するため)', () => {
    expect(createQueryClient().getDefaultOptions().queries?.refetchOnWindowFocus).toBe('always')
  })

  it('キャッシュは端末に保存しない(永続化の仕組みを使っていない)', () => {
    const sources = import.meta.glob(['./*.ts', './*.tsx', '!./*.test.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    expect(Object.keys(sources).length).toBeGreaterThan(3)
    for (const [file, source] of Object.entries(sources)) {
      expect(source, file).not.toMatch(/persistQueryClient|persister|PersistQueryClientProvider|createSyncStoragePersister/)
    }
    expect(packageJson).not.toMatch(/query-(sync-storage|async-storage)-persister|react-query-persist-client/)
  })
})

describe('明細の変更', () => {
  it('その月の月データ、最近の明細、サブスクだけを無効にする', async () => {
    const { qc, invalidated } = setup()
    await invalidateTransactions(qc, ['2026-11-14'])
    expect(invalidated()).toEqual(['recent', 'tx 2026-11', 'schedule 2026-11', 'subscription 2026'])
  })

  it('日付の月を変えたときは、変更前と変更後の両方の月を無効にする', async () => {
    const { qc, invalidated } = setup()
    await invalidateTransactions(qc, ['2026-10-31', '2026-12-01'])
    expect(invalidated()).toEqual([
      'recent',
      'tx 2026-10',
      'schedule 2026-10',
      'tx 2026-12',
      'schedule 2026-12',
      'subscription 2026',
    ])
  })

  it('同じ月の中で日付を変えたときは、その月を1回だけ無効にする', async () => {
    const { qc, invalidated } = setup()
    await invalidateTransactions(qc, ['2026-11-01', '2026-11-30'])
    expect(invalidated()).toEqual(['recent', 'tx 2026-11', 'schedule 2026-11', 'subscription 2026'])
  })

  it('新規登録のように変更前の日付がないときは、変更後の月だけ', async () => {
    const { qc, invalidated } = setup()
    await invalidateTransactions(qc, [undefined, '2026-12-05'])
    expect(invalidated()).toEqual(['recent', 'tx 2026-12', 'schedule 2026-12', 'subscription 2026'])
  })

  it('費目と固定費は無効にしない', async () => {
    const { qc, invalidated } = setup()
    await invalidateTransactions(qc, ['2026-11-14'])
    expect(invalidated()).not.toContain('categories')
    expect(invalidated()).not.toContain('fixedCosts')
  })
})

describe('固定費の変更', () => {
  it('固定費と、すべての月、サブスクを無効にする。最近の明細と費目は無効にしない', async () => {
    const { qc, invalidated } = setup()
    await invalidateFixedCosts(qc)
    expect(invalidated()).toEqual([
      'fixedCosts',
      'tx 2026-10',
      'schedule 2026-10',
      'tx 2026-11',
      'schedule 2026-11',
      'tx 2026-12',
      'schedule 2026-12',
      'subscription 2026',
    ])
  })
})

describe('費目の変更', () => {
  it('費目だけを無効にする', async () => {
    const { qc, invalidated } = setup()
    await invalidateCategories(qc)
    expect(invalidated()).toEqual(['categories'])
  })
})

describe('ログアウト', () => {
  it('すべてのキャッシュを消す', () => {
    const { qc } = setup()
    expect(qc.getQueryCache().getAll().length).toBeGreaterThan(0)
    clearCache(qc)
    expect(qc.getQueryCache().getAll()).toHaveLength(0)
    expect(qc.getQueryData(keys.fixedCosts)).toBeUndefined()
  })

  it('消したあとは、前のユーザーのデータを読み出せない', () => {
    const qc = new QueryClient()
    qc.setQueryData(keys.monthTransactions('2026-11'), [{ id: 'secret' }])
    clearCache(qc)
    expect(qc.getQueryData(keys.monthTransactions('2026-11'))).toBeUndefined()
  })
})
