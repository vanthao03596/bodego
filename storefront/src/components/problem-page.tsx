import { useRouter } from '@tanstack/react-router'

import { m } from '../paraglide/messages'
import { Button, ButtonLink } from './button'

export function NotFoundPage() {
  return (
    <Message title={m.problems_not_found()} text={m.problems_not_found_hint()}>
      <ButtonLink to="/san-pham">{m.see_all_products()}</ButtonLink>
    </Message>
  )
}

export function ErrorPage() {
  const router = useRouter()
  return (
    <Message title={m.problems_not_loaded()} text={m.problems_not_loaded_hint()}>
      <Button onClick={() => router.invalidate()}>{m.problems_retry()}</Button>
    </Message>
  )
}

export function Message({
  title,
  text,
  children,
}: {
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <main className="shell flex flex-col items-start gap-3 py-16">
      <h1 className="text-2xl font-extrabold">{title}</h1>
      <p className="mb-3 text-muted-foreground">{text}</p>
      {children}
    </main>
  )
}
