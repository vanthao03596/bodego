import { getRouteApi } from '@tanstack/react-router'

const root = getRouteApi('__root__')

/** The shop's details and menu, which the root route loaded. */
export const useShop = () => root.useLoaderData()
