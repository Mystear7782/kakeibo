import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { invalidateCategories, invalidateFixedCosts, invalidateTransactions } from './cache'
import { addMonths, monthOf, todayJst, yearOf } from './lib/date'
import type { Category, FixedCost, FixedFilter, PayMethod, Transaction, TxType } from './lib/model'
import { useErrorToast } from './lib/useErrorToast'
import {
  categoriesQuery,
  fixedCostsQuery,
  monthScheduleQuery,
  monthTransactionsQuery,
  subscriptionQuery,
} from './queries'

const FIXED_FILTER_KEY = 'kakeibo:fixed-filter'

// 端末に残す表示の好み。読み書きできない環境(プライベートブラウズなど)でも動くようにする
function loadFixedFilter(): FixedFilter {
  try {
    return localStorage.getItem(FIXED_FILTER_KEY) === 'exclude-subscription' ? 'exclude-subscription' : 'all'
  } catch {
    return 'all'
  }
}

// モバイル版とPC版は、同じ状態を使う。ウィンドウ幅の変更で外枠が入れ替わっても、
// 入力中の内容、編集中の明細、選択中の月と日、読み込み済みのデータを失わない。

export interface EntryDraft {
  type: TxType
  amount: string
  date: string
  categoryId: string
  pay: PayMethod
  memo: string
  /** 編集中の明細。null なら新規入力 */
  editing: Transaction | null
}

export interface AppState {
  email: string
  onSignOut: () => void

  categories: Category[]
  fixedCosts: FixedCost[]
  /** 固定費の一覧に、サブスクを含めるか。モバイル版とPC版で共有し、端末に残す */
  fixedFilter: FixedFilter
  setFixedFilter: (filter: FixedFilter) => void
  /**
   * 変更の後に呼ぶ。変更の種類に応じて、読み直すデータだけを無効にする（cache.ts）。
   * 無効にしたデータは、表示中のものはすぐ、表示していないものは次に開くときに裏で読み直す
   */
  invalidate: {
    /** 明細の登録・更新・削除。変更前と変更後の日付を渡す（月が変わったときは両方の月を読み直す） */
    transactions: (dates: (string | null | undefined)[]) => void
    /** 固定費の登録・更新・削除 */
    fixedCosts: () => void
    /** 費目の追加・変更・並び替え・非表示 */
    categories: () => void
  }

  toast: string
  notify: (text: string) => void

  entry: {
    draft: EntryDraft
    patch: (p: Partial<EntryDraft>) => void
    startEdit: (t: Transaction) => void
    /** 金額・費目・メモを空にして、新規入力に戻す */
    reset: () => void
  }

  cal: {
    month: string
    day: number
    select: (month: string, day: number) => void
  }
}

const AppContext = createContext<AppState | null>(null)

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('AppProvider の中で使ってください')
  return ctx
}

type Props = {
  email: string
  onSignOut: () => void
  children: ReactNode
}

const NO_CATEGORIES: Category[] = []
const NO_FIXED_COSTS: FixedCost[] = []

export function AppProvider({ email, onSignOut, children }: Props) {
  const queryClient = useQueryClient()
  // 初期費目の作成が済んだか。済むまで、費目と固定費は読み込まない
  const [ready, setReady] = useState(false)
  const [bootError, setBootError] = useState(false)
  const [fixedFilter, setFixedFilterState] = useState<FixedFilter>(loadFixedFilter)
  const setFixedFilter = useCallback((filter: FixedFilter) => {
    setFixedFilterState(filter)
    try {
      localStorage.setItem(FIXED_FILTER_KEY, filter)
    } catch {
      // 保存できなくても、この画面の間は切り替えられる
    }
  }, [])
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const notify = useCallback((text: string) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 1800)
  }, [])

  const bootstrap = useCallback(async () => {
    setBootError(false)
    try {
      await api.ensureDefaultCategories()
      setReady(true)
    } catch {
      setBootError(true)
    }
  }, [])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  const categoriesQ = useQuery({ ...categoriesQuery(), enabled: ready })
  const fixedCostsQ = useQuery({ ...fixedCostsQuery(), enabled: ready })
  const categories = categoriesQ.data ?? NO_CATEGORIES
  const fixedCosts = fixedCostsQ.data ?? NO_FIXED_COSTS
  const loaded = ready && categoriesQ.data !== undefined && fixedCostsQ.data !== undefined
  // 最初の読み込みに失敗したときだけ、全画面のエラーにする。表示後の読み直しの失敗はトーストで知らせる
  const loadError =
    bootError || (ready && ((categoriesQ.isError && categoriesQ.data === undefined) || (fixedCostsQ.isError && fixedCostsQ.data === undefined)))

  useErrorToast(
    loaded && (categoriesQ.isError || fixedCostsQ.isError),
    Math.max(categoriesQ.errorUpdatedAt, fixedCostsQ.errorUpdatedAt),
    '最新の状態を読み込めませんでした',
    notify,
  )

  const retry = useCallback(() => {
    if (!ready) void bootstrap()
    void categoriesQ.refetch()
    void fixedCostsQ.refetch()
  }, [ready, bootstrap, categoriesQ, fixedCostsQ])

  const invalidate = useMemo<AppState['invalidate']>(
    () => ({
      transactions: (dates) => void invalidateTransactions(queryClient, dates),
      fixedCosts: () => void invalidateFixedCosts(queryClient),
      categories: () => void invalidateCategories(queryClient),
    }),
    [queryClient],
  )

  // ===== 入力フォーム =====
  const [draft, setDraft] = useState<EntryDraft>(() => ({
    type: 'expense',
    amount: '',
    date: todayJst(),
    categoryId: '',
    pay: 'card',
    memo: '',
    editing: null,
  }))
  const patchDraft = useCallback((p: Partial<EntryDraft>) => setDraft((d) => ({ ...d, ...p })), [])
  const startEdit = useCallback((t: Transaction) => {
    setDraft({
      type: t.type as TxType,
      amount: String(t.amount),
      date: t.occurred_on,
      categoryId: t.category_id,
      pay: t.payment_method as PayMethod,
      memo: t.memo,
      editing: t,
    })
  }, [])
  const resetDraft = useCallback(
    () => setDraft((d) => ({ ...d, editing: null, amount: '', categoryId: '', memo: '' })),
    [],
  )

  // ===== カレンダーの選択 =====
  const [cal, setCal] = useState(() => {
    const today = todayJst()
    return { month: monthOf(today), day: Number(today.slice(8, 10)) }
  })
  const select = useCallback((month: string, day: number) => setCal({ month, day }), [])

  const value = useMemo<AppState>(
    () => ({
      email,
      onSignOut,
      categories,
      fixedCosts,
      fixedFilter,
      setFixedFilter,
      invalidate,
      toast,
      notify,
      entry: { draft, patch: patchDraft, startEdit, reset: resetDraft },
      cal: { ...cal, select },
    }),
    [email, onSignOut, categories, fixedCosts, fixedFilter, setFixedFilter, invalidate, toast, notify, draft, patchDraft, startEdit, resetDraft, cal, select],
  )

  // ===== 先読み =====
  // 起動時の読み込みが終わったら、今月と前後の月、今年のサブスクを裏で読む。
  // 月を移動したら、移動先の前後の月も読む。すでに新しいデータがあるものは読み直さない
  useEffect(() => {
    if (!loaded) return
    for (const delta of [-1, 0, 1]) {
      const month = addMonths(cal.month, delta)
      void queryClient.prefetchQuery(monthTransactionsQuery(month))
      void queryClient.prefetchQuery(monthScheduleQuery(month))
    }
  }, [loaded, cal.month, queryClient])

  useEffect(() => {
    if (!loaded) return
    void queryClient.prefetchQuery(subscriptionQuery(yearOf(todayJst())))
  }, [loaded, queryClient])

  if (!loaded) {
    return (
      <div className="app">
        <div className="center">
          {loadError ? (
            <>
              <p>データを読み込めませんでした</p>
              <button type="button" className="btn-primary btn-inline" onClick={retry}>
                再読み込み
              </button>
            </>
          ) : (
            <p className="empty">読み込み中…</p>
          )}
        </div>
      </div>
    )
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}
