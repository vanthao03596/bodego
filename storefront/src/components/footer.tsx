import { Link } from '@tanstack/react-router'

import { policies } from '../content/policies'
import type { Site } from '../server/env.server'

export function Footer({ site }: { site: Site }) {
  const item = 'flex min-h-11 items-center hover:underline'
  return (
    <footer className="mt-auto bg-tile pt-6 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
      <div className="shell flex flex-wrap justify-between gap-x-12 gap-y-4">
        <div className="flex max-w-xs flex-col gap-2 text-sm text-muted-foreground">
          <p className="text-lg font-extrabold text-foreground">{site.name}</p>
          {site.business && <p>{site.business}</p>}
          {site.taxCode && <p>Mã số thuế {site.taxCode}</p>}
          {site.address && <p>Địa chỉ: {site.address}</p>}
          {site.phone && (
            <p>
              Điện thoại: <a href={`tel:${site.phone.replaceAll(/\s/g, '')}`}>{site.phone}</a>
            </p>
          )}
          {site.email && (
            <p>
              Email: <a href={`mailto:${site.email}`}>{site.email}</a>
            </p>
          )}
        </div>
        <nav aria-label="Trợ giúp">
          <ul className="grid grid-cols-2 gap-x-10 text-[0.9375rem]">
            <li>
              <Link to="/tra-cuu-don" className={item}>
                Tra cứu đơn hàng
              </Link>
            </li>
            {Object.entries(policies).map(([page, { title }]) => (
              <li key={page}>
                <Link to="/chinh-sach/$page" params={{ page }} className={item}>
                  {title}
                </Link>
              </li>
            ))}
            {site.zalo && (
              <li>
                <a href={site.zalo} className={item}>
                  Nhắn Zalo cho shop
                </a>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </footer>
  )
}
