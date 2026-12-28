import { useRouter } from '@tanstack/react-router'

import { m } from '../messages'
import { Button, ButtonLink } from './button'

export function NotFoundPage() {
  return (
    <Message title={m.problems.notFound} text={m.problems.notFoundHint}>
      <ButtonLink to="/san-pham">{m.seeAllProducts}</ButtonLink>
    </Message>
  )
}

export function ErrorPage() {
  const router = useRouter()
  return (
    <Message title={m.problems.notLoaded} text={m.problems.notLoadedHint}>
      <Button onClick={() => router.invalidate()}>{m.problems.retry}</Button>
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
