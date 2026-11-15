import { QueryClient } from '@tanstack/react-query'
import { monthOf } from './lib/date'

// 読み込んだデータは、メモリの中だけに持つ。localStorage、IndexedDB、Service Worker には保存しない
// （お金のデータをブラウザに残さないため。永続化のプラグインは使わない）。

/** この間は、同じデータを表示するときにDBへ問い合わせない */
export const STALE_TIME = 30 * 1000
/** 使っていないデータをメモリから消すまでの時間 */
export const GC_TIME = 30 * 60 * 1000

export const keys = {
  categories: ['categories'] as const,
  fixedCosts: ['fixedCosts'] as const,
  recent: ['recent'] as const,
  // 月の明細と予定は、同じ月をまとめて読み直せるよう、先頭を ['month', 'YYYY-MM'] で揃える
  month: (month: string) => ['month', month] as const,
  monthTransactions: (month: string) => ['month', month, 'transactions'] as const,
  monthSchedule: (month: string) => ['month', month, 'schedule'] as const,
  subscription: (year: number) => ['subscription', year] as const,
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME,
        gcTime: GC_TIME,
        retry: 1,
        // アプリやブラウザのタブが前面に戻ったら、表示中のデータを必ず読み直す。
        // チャットからMCPで変更した内容を、戻ったときに反映するため（iOSのホーム画面のPWAも
        // visibilitychange で検知される）
        refetchOnWindowFocus: 'always',
      },
    },
  })
}

/**
 * 明細の登録・更新・削除のあとに、読み直すデータを無効にする。
 * dates には、変更前と変更後の日付を渡す（日付の月を変えたときは、両方の月を読み直すため）。
 */
export function invalidateTransactions(qc: QueryClient, dates: (string | null | undefined)[]): Promise<void> {
  const months = new Set(dates.filter((d): d is string => !!d).map(monthOf))
  return Promise.all([
    ...[...months].map((m) => qc.invalidateQueries({ queryKey: keys.month(m) })),
    qc.invalidateQueries({ queryKey: keys.recent }),
    qc.invalidateQueries({ queryKey: ['subscription'] }),
  ]).then(() => undefined)
}

/** 固定費の登録・更新・削除のあと。予定と自動記録は全期間に関わるので、すべての月を読み直す */
export function invalidateFixedCosts(qc: QueryClient): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.fixedCosts }),
    qc.invalidateQueries({ queryKey: ['month'] }),
    qc.invalidateQueries({ queryKey: ['subscription'] }),
  ]).then(() => undefined)
}

/** 費目の追加・変更・並び替え・非表示のあと */
export function invalidateCategories(qc: QueryClient): Promise<void> {
  return qc.invalidateQueries({ queryKey: keys.categories })
}

/** ログアウトやユーザーの切り替えのとき。前のユーザーのデータが一瞬も見えないよう、すべて消す */
export function clearCache(qc: QueryClient): void {
  qc.clear()
}
