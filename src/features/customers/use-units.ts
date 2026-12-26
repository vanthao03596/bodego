import { queryOptions, useQuery } from '@tanstack/react-query'

import { loadUnits } from './vietnam'

const unitsQuery = queryOptions({
  queryKey: ['vietnam-units'],
  queryFn: loadUnits,
  staleTime: Infinity,
})

/** The provinces and wards. Empty until they're loaded, and if that fails: typing still works. */
export const useUnits = () => useQuery(unitsQuery).data ?? {}
