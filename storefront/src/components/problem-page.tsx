import { useRouter } from '@tanstack/react-router'

import { Button, ButtonLink } from './button'

export function NotFoundPage() {
  return (
    <Message
      title="Không tìm thấy trang này"
      text="Sản phẩm có thể đã ngừng bán, hoặc đường dẫn bị thiếu."
    >
      <ButtonLink to="/san-pham">Xem tất cả sản phẩm</ButtonLink>
    </Message>
  )
}

export function ErrorPage() {
  const router = useRouter()
  return (
    <Message title="Trang chưa tải được" text="Kiểm tra kết nối mạng rồi thử lại.">
      <Button onClick={() => router.invalidate()}>Thử lại</Button>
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
