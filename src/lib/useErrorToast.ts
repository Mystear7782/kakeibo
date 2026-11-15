import { useEffect } from 'react'

/**
 * 読み込みに失敗したときに、トーストで知らせる。
 * errorUpdatedAt は失敗のたびに変わるので、再試行で続けて失敗したときも知らせる。
 */
export function useErrorToast(
  isError: boolean,
  errorUpdatedAt: number,
  message: string,
  notify: (text: string) => void,
): void {
  useEffect(() => {
    if (isError) notify(message)
  }, [isError, errorUpdatedAt, message, notify])
}
