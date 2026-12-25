import { Badge } from '../../components/ui'
import type { BadgeTone } from '../../components/ui'
import { financialBadge, fulfillmentBadge, returnBadge } from './model'

const show = ([label, tone]: readonly [string, BadgeTone]) => <Badge tone={tone}>{label}</Badge>

export const FinancialBadge = ({ status }: { status: string }) => show(financialBadge(status))
export const FulfillmentBadge = ({ status }: { status: string }) => show(fulfillmentBadge(status))
export function ReturnBadge({ status }: { status: string }) {
  const badge = returnBadge(status)
  return badge ? show(badge) : null
}
