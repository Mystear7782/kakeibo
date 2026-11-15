import { useQueryClient } from '@tanstack/react-query'
import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FAKE_API } from './api'
import { clearCache } from './cache'
import { Login } from './Login'
import { DesktopShell } from './DesktopShell'
import { Shell } from './Shell'
import { supabase } from './lib/supabase'
import { useIsDesktop } from './lib/useIsDesktop'
import { AppProvider } from './state'

const noop = () => undefined

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const isDesktop = useIsDesktop()
  const queryClient = useQueryClient()
  const userIdRef = useRef<string | null>(null)
  const signOut = useCallback(() => void supabase.auth.signOut(), [])

  useEffect(() => {
    if (FAKE_API) return
    // ログアウトやユーザーの切り替えでは、画面を切り替える前にキャッシュを消す。
    // 前のユーザーのデータが、次の画面に一瞬でも見えないようにするため
    const follow = (next: Session | null) => {
      const id = next?.user.id ?? null
      if (id !== userIdRef.current) {
        clearCache(queryClient)
        userIdRef.current = id
      }
      setSession(next)
    }
    supabase.auth.getSession().then(({ data }) => follow(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => follow(next))
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  // 幅が変わっても AppProvider は入れ替えない。入力中の内容や選択中の月日、ログイン状態を残すため
  const shell = isDesktop ? <DesktopShell /> : <Shell />

  if (FAKE_API) {
    return (
      <AppProvider email="demo@example.com" onSignOut={noop}>
        {shell}
      </AppProvider>
    )
  }
  if (session === undefined) return null
  if (!session) return <Login />

  // ユーザーが変わったら状態を持ち越さないよう key で作り直す
  return (
    <AppProvider key={session.user.id} email={session.user.email ?? ''} onSignOut={signOut}>
      {shell}
    </AppProvider>
  )
}
