import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../../../components/button'
import { Spinner } from '../../../components/ui'
import { blockTypeLabels } from '../../../features/website/model'
import { previewPath } from '../../../features/website/preview'
import type { FromPreview, ToPreview } from '../../../features/website/preview'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'

export type Device = 'computer' | 'phone'
/** A computer is wider if there's room for it. */
const widths: Record<Device, number> = { computer: 1280, phone: 390 }
/** The edge of the drawn phone. */
const RIM = 6
/** How long the website may take to answer, in milliseconds. */
const PATIENCE = 10_000

const texts: ToPreview['texts'] = {
  names: blockTypeLabels,
  add: m.website_add_here(),
  nothing: m.website_nothing_to_show(),
  start: m.website_add_first_block(),
}

type Shown = Omit<ToPreview, 'from' | 'scale' | 'texts'>

/** The website itself, as wide as on that device, and as small as it has to be to fit. */
export function WebsitePreview({
  webUrl,
  device,
  tabIndex,
  onMessage,
  ...shown
}: Shown & {
  /** Empty if the shop has no website yet. */
  webUrl: string
  device: Device
  tabIndex?: number
  onMessage: (message: FromPreview) => void
}) {
  /** Counts up to load the page once more. */
  const [tries, setTries] = useState(0)
  if (!webUrl) return <Message>{m.website_no_address()}</Message>
  return (
    <Frame
      key={tries}
      page={new URL(previewPath, webUrl)}
      device={device}
      tabIndex={tabIndex}
      onMessage={onMessage}
      onRetry={() => setTries(tries + 1)}
      shown={shown}
    />
  )
}

function Frame({
  page,
  device,
  tabIndex,
  onMessage,
  onRetry,
  shown,
}: {
  page: URL
  device: Device
  tabIndex?: number
  onMessage: (message: FromPreview) => void
  onRetry: () => void
  shown: Shown
}) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [answer, setAnswer] = useState<'waiting' | 'late' | 'ready'>('waiting')
  const phone = device === 'phone'
  const width = phone ? widths.phone : Math.max(widths.computer, room.width)
  const rim = phone ? RIM : 0
  const scale = room.width > 0 ? Math.min(1, (room.width - 2 * rim) / width) : 1

  useLayoutEffect(() => {
    const at = box.current
    if (!at) return undefined
    const observer = new ResizeObserver(() =>
      setRoom({ width: at.clientWidth, height: at.clientHeight }),
    )
    observer.observe(at)
    return () => observer.disconnect()
  }, [])

  const { origin } = page
  const send = useEffectEvent(() => {
    const message: ToPreview = { from: 'panel', scale, texts, ...shown }
    frame.current?.contentWindow?.postMessage(message, origin)
  })
  const hear = useEffectEvent((event: MessageEvent<FromPreview | undefined>) => {
    if (event.source !== frame.current?.contentWindow || event.origin !== origin) return
    if (event.data?.from !== 'preview') return
    if (event.data.type === 'ready') {
      setAnswer('ready')
      send()
    } else onMessage(event.data)
  })
  useEffect(() => {
    const listen = (event: MessageEvent<FromPreview | undefined>) => hear(event)
    window.addEventListener('message', listen)
    const timer = setTimeout(() => setAnswer((now) => (now === 'waiting' ? 'late' : now)), PATIENCE)
    return () => {
      window.removeEventListener('message', listen)
      clearTimeout(timer)
    }
  }, [])
  const { look, title, blocks, chosen, over, slide, scrolls, canAdd, still } = shown
  useEffect(() => {
    if (answer === 'ready') send()
  }, [answer, look, title, blocks, chosen, over, slide, scrolls, canAdd, still, scale])

  return (
    <div className={cn('size-full', phone ? 'p-3 sm:py-5' : 'sm:p-4')}>
      <div ref={box} className="relative size-full">
        <div
          className={cn(
            'mx-auto h-full overflow-hidden border-border-strong bg-surface',
            phone
              ? 'box-border rounded-[1.75rem] border-[6px]'
              : 'sm:rounded-lg sm:shadow-sm sm:ring-1 sm:ring-border-strong',
          )}
          style={{ width: phone ? width * scale + 2 * RIM : undefined }}
        >
          <iframe
            ref={frame}
            title={m.website_preview_frame()}
            tabIndex={tabIndex}
            src={page.href}
            sandbox="allow-scripts allow-same-origin"
            className={cn('block origin-top-left border-0', answer !== 'ready' && 'invisible')}
            style={{
              width,
              height: Math.max(0, room.height - 2 * rim) / scale,
              transform: `scale(${scale})`,
            }}
          />
        </div>
        {answer !== 'ready' && (
          <div className="absolute inset-0">
            {answer === 'waiting' ? (
              <div
                role="status"
                aria-label={m.loading()}
                className="grid size-full place-items-center"
              >
                <Spinner className="size-5 text-muted-foreground" />
              </div>
            ) : (
              <Message action={<Button onClick={onRetry}>{m.try_again()}</Button>}>
                {m.website_no_answer({ url: origin })}
              </Message>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Message({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <div className="grid size-full place-items-center p-6">
      <div role="status" className="grid max-w-sm justify-items-center gap-4 text-center text-sm">
        <p className="text-muted-foreground">{children}</p>
        {action}
      </div>
    </div>
  )
}
