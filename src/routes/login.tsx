import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { ButtonAnchor } from '../components/links'
import { Spinner } from '../components/ui'
import { appConfig, pageTitle } from '../config/app'
import { homeLink } from '../config/navigation'
import { http } from '../lib/api/http'
import { auth, useSessionUser } from '../lib/auth/auth'
import { safeRedirectPath } from '../lib/routing'
import { languages, t } from '../lib/text'
import { rememberedLanguage, startIn } from '../lib/text/remembered'

const loginErrors = {
  failed: t('Đăng nhập không thành công. Hãy thử lại.'),
  no_access: t(
    'Tài khoản này chưa có quyền truy cập. Nhờ quản trị viên thêm địa chỉ email của bạn.',
  ),
}

const loginSearchSchema = z.object({
  /** Where to go after signing in. Set by the `_app` guard; validated before use. */
  redirect: z.string().optional().catch(undefined),
  /** Set by the API when a login fails. */
  error: z.enum(['failed', 'no_access']).optional().catch(undefined),
})

/** On a device that nobody has read the panel on yet. */
async function startInShopLanguage() {
  if (rememberedLanguage()) return
  const shop = z.object({ language: z.enum(languages) })
  await http.get('/language', shop, { public: true }).then(
    ({ language }) => startIn(language),
    () => {}, // Then it's in Vietnamese.
  )
}

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  beforeLoad: async ({ context, search }) => {
    await context.auth.load()
    if (!context.auth.isAuthenticated()) return startInShopLanguage()
    const destination = safeRedirectPath(search.redirect)
    throw destination
      ? redirect({ href: destination, replace: true })
      : redirect({ ...homeLink, replace: true })
  },
  head: () => ({ meta: [{ title: pageTitle(t('Đăng nhập')) }] }),
  component: LoginPage,
})

function LoginPage() {
  const search = Route.useSearch()
  const user = useSessionUser()
  const [leaving, setLeaving] = useState(false)
  const busy = leaving || user !== null

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <p className="text-sm font-semibold text-link">{appConfig.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{t('Đăng nhập')}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {search.redirect
            ? t('Đăng nhập để tiếp tục đến trang bạn cần.')
            : t('Đăng nhập bằng tài khoản công việc.')}
        </p>
        {search.error && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {loginErrors[search.error]}
          </p>
        )}
        {/* Not a router link: the API sends the browser on to the identity provider. */}
        <ButtonAnchor
          variant="primary"
          className="mt-6 w-full"
          href={auth.loginUrl(safeRedirectPath(search.redirect) ?? '/')}
          onClick={() => setLeaving(true)}
        >
          {busy && <Spinner className="size-3.5" />}
          {busy ? t('Đang đăng nhập') : t('Tiếp tục đăng nhập')}
        </ButtonAnchor>
      </div>
    </main>
  )
}
