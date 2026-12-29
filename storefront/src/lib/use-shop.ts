import { getRouteApi } from '@tanstack/react-router'
import { useMemo } from 'react'

import { createDates } from './dates'
import { moneyOf } from './money'

const root = getRouteApi('__root__')

/** The shop's details and menu, which the root route loaded. */
export const useShop = () => root.useLoaderData()

export const useMoney = () => moneyOf(useShop().shop)

export function useDates() {
  const { shop } = useShop()
  return useMemo(() => createDates(shop), [shop])
}
