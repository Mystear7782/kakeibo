import { queryOptions } from '@tanstack/react-query'
import { api } from './api'
import { keys } from './cache'
import { monthEnd, monthStart } from './lib/date'

// 取得関数は src/api/ のものをそのまま使う。キーの付け方は cache.ts にまとめている。

export const categoriesQuery = () =>
  queryOptions({ queryKey: keys.categories, queryFn: () => api.listCategories() })

export const fixedCostsQuery = () =>
  queryOptions({ queryKey: keys.fixedCosts, queryFn: () => api.listFixedCosts() })

export const recentQuery = () =>
  queryOptions({ queryKey: keys.recent, queryFn: () => api.listRecentTransactions(5) })

export const monthTransactionsQuery = (month: string) =>
  queryOptions({
    queryKey: keys.monthTransactions(month),
    queryFn: () => api.listTransactions(monthStart(month), monthEnd(month)),
  })

export const monthScheduleQuery = (month: string) =>
  queryOptions({ queryKey: keys.monthSchedule(month), queryFn: () => api.getMonthSchedule(month) })

export const subscriptionQuery = (year: number) =>
  queryOptions({ queryKey: keys.subscription(year), queryFn: () => api.getSubscriptionSummary(year) })
