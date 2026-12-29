import { taxName } from '../../../lib/format'
import { Link, createFileRoute, linkOptions } from '@tanstack/react-router'

import { Card, CardHeader, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { usePermissions } from '../../../lib/auth/auth'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/reports/')({
  head: () => ({ meta: [{ title: pageTitle(m.reports()) }] }),
  component: ReportsPage,
})

// Each report is also in the menu: `config/navigation.ts`.
const groups = [
  {
    title: m.sales(),
    reports: linkOptions([
      {
        to: '/reports/sales',
        label: m.sales_and_gross_profit(),
        about: m.reports_by_day_product_category_channel(),
      },
      {
        to: '/reports/returns',
        label: m.returns_and_cancellations(),
        about: m.reports_how_many_orders_are_cancelled(),
      },
      {
        to: '/reports/discounts',
        label: m.discount_results(),
        about: m.reports_how_many_orders_each_code(),
      },
      {
        to: '/reports/customers',
        label: m.new_and_returning_customers(),
        about: m.reports_number_of_customers_and_sales(),
      },
    ]),
  },
  {
    title: m.reports_money_and_tax(),
    reports: linkOptions([
      {
        to: '/reports/payments',
        label: m.payments_received(),
        about: m.reports_what_came_in_and_went(),
      },
      {
        to: '/reports/unpaid',
        label: m.unpaid_orders(),
        about: m.reports_who_still_owes_what(),
      },
      {
        to: '/reports/tax',
        get label() {
          return m.and_sales_ledger({ tax: taxName() })
        },
        get about() {
          return m.reports_sales_and_by_month({ tax: taxName() })
        },
      },
    ]),
  },
  {
    title: m.inventory_group(),
    needs: 'inventory.view',
    reports: linkOptions([
      {
        to: '/reports/stock',
        label: m.stock_movements(),
        about: m.reports_opening_stock_in_out(),
      },
      {
        to: '/reports/stock-health',
        label: m.reports_low_and_slow_stock(),
        about: m.reports_how_many_days_it_still(),
      },
    ]),
  },
] as const

function ReportsPage() {
  const can = usePermissions()
  const shown = groups.filter((group) => !('needs' in group) || can(group.needs))
  return (
    <div className="space-y-page">
      <PageHeader title={m.reports()} />
      <div className="grid items-start gap-page lg:grid-cols-2">
        {shown.map(({ title, reports }) => (
          <Card key={title}>
            <CardHeader title={title} />
            <ul className="mt-3 divide-y divide-divider border-t border-divider">
              {reports.map(({ label, about, ...link }) => (
                <li key={link.to}>
                  <Link
                    {...link}
                    className="block px-card py-3 text-sm transition-colors hover:bg-muted/50 focus-visible:-outline-offset-2 active:bg-muted"
                  >
                    <span className="font-medium">{label}</span>
                    <span className="block text-muted-foreground">{about}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  )
}
