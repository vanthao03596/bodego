import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import type { ReactNode } from 'react'

import { ComputerIcon, PhoneIcon } from '../../../components/icons'
import { m } from '../../../lib/text'
import type { Device } from './website-preview'

/** The top of the screen: where someone is, and what they can do there. */
export function WebsiteBar({
  back,
  title,
  status,
  device,
  onDevice,
  children,
}: {
  back: ReactNode
  title: ReactNode
  status: string
  /** None on a phone, which only shows its own width. */
  device: Device | undefined
  onDevice: (device: Device) => void
  children: ReactNode
}) {
  return (
    <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)] sm:px-3">
      {back}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold">{title}</h1>
        <p role="status" title={status} className="truncate text-xs text-muted-foreground">
          {status}
        </p>
      </div>
      {device && (
        <SegmentedControl<Device>
          aria-label={m.website_preview_on()}
          value={device}
          onValueChange={(next) => next && onDevice(next)}
        >
          <SegmentedControlIndicator />
          {(
            [
              ['computer', m.website_preview_computer(), <ComputerIcon key="" />],
              ['phone', m.website_preview_phone(), <PhoneIcon key="" />],
            ] as const
          ).map(([value, label, icon]) => (
            <SegmentedControlItem key={value} value={value} aria-label={label} title={label}>
              {icon}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
      <div className="flex flex-1 items-center justify-end gap-1 max-sm:flex-none">{children}</div>
    </header>
  )
}
