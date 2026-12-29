import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { dateOf, daysInMonth, firstWeekday } from '../lib/date'
import { num, yen } from '../lib/format'
import {
  PAY_LABELS,
  buildCalendar,
  type CalendarSummary,
  type ScheduleRow,
  type Transaction,
} from '../lib/model'
import { useErrorToast } from '../lib/useErrorToast'
import { monthScheduleQuery, monthTransactionsQuery } from '../queries'
import { useApp } from '../state'
import { COLORS } from '../ui'
import { txAmountText, txColor } from './Entry'

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const MUTED = 'var(--muted)'

const NO_TRANSACTIONS: Transaction[] = []
const NO_SCHEDULE: ScheduleRow[] = []

/**
 * 月の明細と未記録の固定費を読み込み、集計する。
 * 月ごとにキャッシュするので、一度開いた月はすぐ表示し、裏で読み直して差し替える。
 * データは月ごとのキーで持つため、月を移動している間に前の月のデータが混ざることはない。
 */
export function useMonthData(month: string) {
  const { notify } = useApp()
  const tx = useQuery(monthTransactionsQuery(month))
  const schedule = useQuery(monthScheduleQuery(month))

  useErrorToast(
    tx.isError || schedule.isError,
    Math.max(tx.errorUpdatedAt, schedule.errorUpdatedAt),
    'カレンダーを読み込めませんでした',
    notify,
  )

  const transactions = tx.data ?? NO_TRANSACTIONS
  const rows = schedule.data ?? NO_SCHEDULE
  const summary = useMemo(() => buildCalendar(transactions, rows), [transactions, rows])
  // この月のデータが、まだ一度も届いていない（キャッシュがない）間だけ true
  const loading = tx.isPending || schedule.isPending
  return { transactions, schedule: rows, summary, loading }
}

type MonthCalendarProps = {
  month: string
  day: number
  today: string
  summary: CalendarSummary
  onPick: (day: number) => void
  /** pc は日ごとの金額を省略せずに書く */
  variant?: 'mobile' | 'pc'
}

export function MonthCalendar({ month, day, today, summary, onPick, variant = 'mobile' }: MonthCalendarProps) {
  const m = Number(month.slice(5, 7))
  const pc = variant === 'pc'
  return (
    <div className={pc ? 'cal-wrap-pc' : undefined}>
      <div aria-hidden="true" className="weekdays">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="cal-grid">
        {Array.from({ length: daysInMonth(month) }, (_, i) => i + 1).map((d) => {
          const st = summary.days[d]
          const pay = (st?.paid ?? 0) + (st?.planned ?? 0)
          const on = d === day
          const isToday = dateOf(month, d) === today
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              aria-label={`${m}月${d}日 支払い${yen(pay)}${st?.income ? ` 収入${yen(st.income)}` : ''}`}
              className={pc ? 'cal-cell cal-cell-pc' : 'cal-cell'}
              style={{ gridColumnStart: d === 1 ? firstWeekday(month) + 1 : undefined }}
              onClick={() => onPick(d)}
            >
              <span className="cal-day" style={{ color: isToday ? COLORS.expense : undefined, fontWeight: isToday ? 700 : 400 }}>
                {d}
              </span>
              {pc ? (
                <>
                  <span className="cal-paid">{st?.paid ? yen(st.paid) : ''}</span>
                  <span className="cal-planned">{st?.planned ? `予定 ${yen(st.planned)}` : ''}</span>
                  <span className="cal-income">{st?.income ? `+${yen(st.income)}` : ''}</span>
                </>
              ) : (
                <>
                  <span className="cal-pay" style={{ color: st?.paid ? 'var(--text)' : MUTED }}>
                    {pay ? num(pay) : ''}
                  </span>
                  <span className="cal-income">{st?.income ? `+${num(st.income)}` : ''}</span>
                </>
              )}
            </button>
          )
        })}
      </div>
      <p className="note">
        {pc
          ? '濃い色は支払い済み、薄い色は予定(固定費)、青は収入です。日付を選ぶと右に内訳が出て、入力の日付もその日になります。'
          : '濃い色の金額は支払い済み、薄い色は支払い予定です。'}
      </p>
    </div>
  )
}

type DayDetailProps = {
  month: string
  day: number
  transactions: Transaction[]
  schedule: ScheduleRow[]
  /** この月のデータを初めて読み込んでいる間 */
  loading?: boolean
  onEditTransaction: (t: Transaction) => void
  onEditSchedule: (row: ScheduleRow) => void
}

export function DayDetail({ month, day, transactions, schedule, loading, onEditTransaction, onEditSchedule }: DayDetailProps) {
  const { categories } = useApp()
  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  const m = Number(month.slice(5, 7))
  const shownDay = Math.min(day, daysInMonth(month))
  const selected = dateOf(month, shownDay)
  const dayTx = transactions.filter((t) => t.occurred_on === selected)
  const daySchedule = schedule.filter((r) => r.due_on === selected)
  const empty = dayTx.length === 0 && daySchedule.length === 0

  return (
    <section aria-label="選択した日の内訳" className="recent">
      <h2>
        {m}月{shownDay}日の内訳
      </h2>
      {loading ? (
        <p className="empty">読み込み中…</p>
      ) : (
        empty && <p className="empty">この日の記録はありません</p>
      )}
      {dayTx.map((t) => (
        <button key={t.id} type="button" className="row-item" onClick={() => onEditTransaction(t)}>
          <span className="row-main">
            <span className="row-title">{t.memo || catName.get(t.category_id)}</span>
            <span className="row-sub">
              {catName.get(t.category_id)}・{PAY_LABELS[t.payment_method]}
            </span>
          </span>
          <span className="row-amount" style={{ color: txColor(t) }}>
            {txAmountText(t)}
          </span>
        </button>
      ))}
      {daySchedule.map((r) => (
        <button key={`${r.fixed_cost_id}-${r.due_on}`} type="button" className="row-item" onClick={() => onEditSchedule(r)}>
          <span className="row-main">
            <span className="row-title">{r.name}</span>
            <span className="row-sub">
              固定費・{r.status === 'planned' ? '支払い予定' : '未記録'}・{PAY_LABELS[r.payment_method]}
            </span>
          </span>
          <span className="row-amount" style={{ color: r.status === 'planned' ? MUTED : 'var(--text)' }}>
            {r.is_estimated ? '約' : ''}
            {yen(r.amount)}
          </span>
        </button>
      ))}
    </section>
  )
}
