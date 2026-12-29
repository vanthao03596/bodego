import type { ReactNode } from 'react'
import { m } from '../../lib/text'

/** The ways to look at a report. Each is a `ViewLink`. */
export function ReportTabs({ children }: { children: ReactNode }) {
  return (
    <div className="border-b border-border">
      <nav
        aria-label={m.reports_view_by()}
        className="-mb-px flex [scrollbar-width:none] gap-5 overflow-x-auto"
      >
        {children}
      </nav>
    </div>
  )
}
