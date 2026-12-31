import { Link } from '@tanstack/react-router'

import { ownPolicy, policies } from '../lib/policies'
import type { Policy } from '../lib/policies'
import { m } from '../paraglide/messages'
import type { PageLink } from '../lib/shop'
import type { Site } from '../server/env.server'
import { LanguageLinks } from './languages'
import { PolicyLink } from './policy-link'

interface FooterProps {
  site: Site
  /** Of the shop's own, the ones that staff want here. */
  pages: Array<PageLink>
}

export function Footer({ site, pages }: FooterProps) {
  const item = 'flex min-h-11 items-center hover:underline'
  return (
    <footer className="mt-auto on-brand pt-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] md:pt-10">
      <div className="shell flex flex-wrap justify-between gap-x-12 gap-y-4">
        <div className="flex max-w-xs flex-col gap-2 text-sm text-muted-foreground">
          <p className="heading text-[1.75rem] text-foreground md:text-[2rem]">{site.name}</p>
          {site.business && <p>{site.business}</p>}
          {site.taxCode && (
            <p>
              {m.layout_tax_code()} {site.taxCode}
            </p>
          )}
          {site.address && (
            <p>
              {m.layout_address()}: {site.address}
            </p>
          )}
          {site.phone && (
            <p>
              {m.layout_phone()}:{' '}
              <a href={`tel:${site.phone.replaceAll(/\s/g, '')}`}>{site.phone}</a>
            </p>
          )}
          {site.email && (
            <p>
              {m.layout_email()}: <a href={`mailto:${site.email}`}>{site.email}</a>
            </p>
          )}
        </div>
        <nav aria-label={m.layout_help()}>
          <ul className="grid grid-cols-2 gap-x-10 text-[0.9375rem]">
            <li>
              <Link to="/tra-cuu-don" className={item}>
                {m.track_order()}
              </Link>
            </li>
            {pages
              .filter(({ policy }) => policy === '')
              .map(({ handle, title }) => (
                <li key={handle} className="max-w-64">
                  <Link to="/trang/$handle" params={{ handle }} className={item}>
                    {title}
                  </Link>
                </li>
              ))}
            {(Object.keys(policies) as Array<Policy>).map((page) => (
              <li key={page} className="max-w-64">
                <PolicyLink page={page} className={item}>
                  {ownPolicy(pages, page)?.title ?? policies[page].title()}
                </PolicyLink>
              </li>
            ))}
            {site.zalo && (
              <li>
                <a href={site.zalo} className={item}>
                  {m.chat_on_zalo()}
                </a>
              </li>
            )}
          </ul>
        </nav>
        <LanguageLinks className="w-full border-t border-border pt-3 text-[0.9375rem]" />
      </div>
    </footer>
  )
}
