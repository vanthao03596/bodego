import { createFileRoute } from '@tanstack/react-router'

import { OrdersIcon } from '../../../../components/icons'

export const Route = createFileRoute('/_app/orders/_list/')({
  component: NoOrderSelected,
})

function NoOrderSelected() {
  return (
    <div className="hidden flex-col items-center rounded-lg border border-dashed border-gray-300 px-6 py-16 text-center lg:flex dark:border-gray-700">
      <OrdersIcon className="size-6 text-gray-400" />
      <p className="mt-3 font-medium">No order selected</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Pick an order to see its items, history and actions here.
      </p>
    </div>
  )
}
