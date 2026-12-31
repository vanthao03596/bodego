import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { ownPolicy } from '../lib/policies'
import type { Policy } from '../lib/policies'
import { useShop } from '../lib/use-shop'

/** Leads to one of the shop's terms: what staff wrote about it, or else what the settings say. */
export function PolicyLink({
  page,
  className = 'text-primary underline',
  ...rest
}: {
  page: Policy
  target?: '_blank'
  className?: string
  children?: ReactNode
}) {
  const own = ownPolicy(useShop().shop.pages, page)
  const props = { ...rest, className }
  return own ? (
    <Link to="/trang/$handle" params={{ handle: own.handle }} {...props} />
  ) : (
    <Link to="/chinh-sach/$page" params={{ page }} {...props} />
  )
}
