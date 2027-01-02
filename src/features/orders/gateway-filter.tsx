import { useQuery } from '@tanstack/react-query'

import { SelectFilter } from '../../components/list'
import { gatewaysQuery, useGatewayName } from './api'
import { gateways } from './model'

interface GatewayFilterProps {
  label: string
  emptyLabel?: string
  value: string | undefined
}

/** One way to pay, online ones too. A link can ask for one that the shop doesn't have anymore. */
export function GatewayFilter({ value, ...props }: GatewayFilterProps) {
  const { data: online = [] } = useQuery(gatewaysQuery)
  const gatewayName = useGatewayName()
  const options = [
    ...new Set([...gateways, ...online.map(({ id }) => id), ...(value ? [value] : [])]),
  ]
  return (
    <SelectFilter
      {...props}
      param="gateway"
      options={options}
      labels={Object.fromEntries(options.map((id) => [id, gatewayName(id)]))}
      value={value}
    />
  )
}
