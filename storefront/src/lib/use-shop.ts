import { getRouteApi } from '@tanstack/react-router'
import { useMemo } from 'react'

import { createDates } from './dates'
import { moneyOf } from './money'

const root = getRouteApi('__root__')

/** The shop's details and menu, which the root route loaded. */
export const useShop = () => root.useLoaderData()

/** Writes amounts in the shop's currency. */
export const useMoney = () => moneyOf(useShop().shop)

/** Writes days and times as the shop does. */
export function useDates() {
  const { timezone, dateFormat, timeFormat } = useShop().shop
  return useMemo(
    () => createDates({ timezone, dateFormat, timeFormat }),
    [timezone, dateFormat, timeFormat],
  )
}
