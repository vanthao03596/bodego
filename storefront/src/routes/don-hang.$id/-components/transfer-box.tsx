import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { useEffect, useState } from 'react'
import { encode } from 'uqr'

import { Button, iconLook } from '../../../components/button'
import { CheckIcon, CopyIcon } from '../../../components/icons'
import { strong } from '../../../components/strong'
import { withinSentence } from '../../../lib/format'
import type { Order } from '../../../lib/shop'
import { useDates, useMoney } from '../../../lib/use-shop'
import { m } from '../../../paraglide/messages'

interface Transfer extends NonNullable<Order['transfer']> {
  amount: number
  /** What to write with it. */
  note: string
  /** The text of the code to scan, or empty if the shop has none. */
  code: string
}

/** How to pay by bank transfer: the code to scan and the same by hand, or what the shop says. */
export function TransferBox({ transfer, payBy }: { transfer: Transfer; payBy: string | null }) {
  const { formatMoment } = useDates()
  const { formatMoney, plainMoney } = useMoney()
  return (
    <>
      {transfer.code && <Code transfer={transfer} />}
      {transfer.guide && (
        <p className="rounded-lg bg-hero p-5 break-words whitespace-pre-line">{transfer.guide}</p>
      )}
      <dl className="-mt-2 divide-y divide-border">
        {transfer.bankName && <Line name={m.transfer_bank()} value={transfer.bankName} />}
        {transfer.account && (
          <Line name={m.transfer_account()} value={transfer.account} copy={transfer.account} />
        )}
        {transfer.holder && <Line name={m.transfer_holder()} value={transfer.holder} />}
        <Line
          name={m.transfer_amount()}
          value={formatMoney(transfer.amount)}
          copy={plainMoney(transfer.amount)}
        />
        <Line name={m.transfer_note()} value={transfer.note} copy={transfer.note} />
      </dl>
      <p role="status" className="flex gap-3 rounded-md bg-tile p-3.5">
        <span
          aria-hidden="true"
          className="mt-2 size-2.5 shrink-0 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
        />
        <span>
          <strong className="font-medium">{m.transfer_waiting()}</strong>{' '}
          {m.transfer_waiting_hint()}
          {payBy && (
            <span className="mt-1 block">
              <ParaglideMessage
                message={m.transfer_deadline}
                inputs={{ by: formatMoment(payBy) }}
                markup={{ strong }}
              />
            </span>
          )}
        </span>
      </p>
    </>
  )
}

function Code({ transfer }: { transfer: Transfer }) {
  const { formatMoney } = useMoney()
  const { data } = encode(transfer.code, { ecc: 'M', border: 2 })
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('')
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg bg-hero p-6">
      <svg
        role="img"
        aria-label={m.transfer_code({ amount: formatMoney(transfer.amount), note: transfer.note })}
        viewBox={`0 0 ${data.length} ${data.length}`}
        shapeRendering="crispEdges"
        className="w-full max-w-64 rounded-md bg-white"
      >
        <path d={path} />
      </svg>
      {/* On one phone the code can't be scanned. Bank apps read it from a picture instead. */}
      <Button
        look="outline"
        onClick={() => saveImage(data, m.transfer_file_name({ note: transfer.note }))}
      >
        {m.transfer_save()}
      </Button>
    </div>
  )
}

/** Two icons in the same place, of which one shows. */
const swap = 'absolute transition-[opacity,scale] duration-150 ease-out'
const away = 'opacity-0 motion-safe:scale-50'

function Line({ name, value, copy }: { name: string; value: string; copy?: string }) {
  /** When it was last copied, so that a second time says so for as long as the first. */
  const [copied, setCopied] = useState<number>()
  useEffect(() => {
    if (copied === undefined) return undefined
    const timer = setTimeout(() => setCopied(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const what = withinSentence(name)
  return (
    <div className="relative flex min-h-14 flex-col justify-center py-1.5">
      <dt className="text-sm text-muted-foreground">{name}</dt>
      <dd className={`font-medium break-words ${copy ? 'pr-13' : ''}`}>
        {value}
        {copy && (
          <button
            type="button"
            aria-label={copied ? m.transfer_copied({ what }) : m.transfer_copy({ what })}
            onClick={async () => {
              await navigator.clipboard.writeText(copy)
              setCopied(performance.now())
            }}
            className={`${iconLook} absolute top-1/2 right-0 -translate-y-1/2 text-primary`}
          >
            <CopyIcon width={20} height={20} className={`${swap} ${copied ? away : ''}`} />
            <CheckIcon width={20} height={20} className={`${swap} ${copied ? '' : away}`} />
          </button>
        )}
      </dd>
    </div>
  )
}

/** Hands the code over as a picture: phones offer to save it to the photos, others download it. */
async function saveImage(cells: Array<Array<boolean>>, name: string) {
  const size = 16
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = cells.length * size
  const draw = canvas.getContext('2d')
  if (!draw) return
  draw.fillStyle = '#fff'
  draw.fillRect(0, 0, canvas.width, canvas.height)
  draw.fillStyle = '#000'
  cells.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) draw.fillRect(x * size, y * size, size, size)
    }),
  )
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) return
  const file = new File([blob], name, { type: 'image/png' })
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    // Closing the share sheet isn't a failure.
    await navigator.share({ files: [file] }).catch(() => undefined)
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}
