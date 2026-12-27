import { Link, createFileRoute, linkOptions } from '@tanstack/react-router'

import { Card, CardHeader, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'

export const Route = createFileRoute('/_app/reports/')({
  head: () => ({ meta: [{ title: pageTitle('Báo cáo') }] }),
  component: ReportsPage,
})

// Each report is also in the menu: `config/navigation.ts`.
const groups = [
  {
    title: 'Bán hàng',
    reports: linkOptions([
      {
        to: '/reports/sales',
        label: 'Bán hàng và lãi gộp',
        about: 'Theo ngày, sản phẩm, danh mục, kênh bán, khu vực và khách hàng.',
      },
    ]),
  },
  {
    title: 'Tiền và thuế',
    reports: linkOptions([
      {
        to: '/reports/payments',
        label: 'Tiền đã thu',
        about: 'Thu và hoàn từng ngày, theo hình thức thanh toán.',
      },
      {
        to: '/reports/unpaid',
        label: 'Đơn chưa thu tiền',
        about: 'Ai còn thiếu bao nhiêu, chờ mấy ngày rồi, đơn nào đã giao mà tiền chưa về.',
      },
      {
        to: '/reports/tax',
        label: 'VAT và sổ doanh thu',
        about: 'Doanh thu và VAT từng tháng, kèm từng chứng từ để đưa kế toán.',
      },
    ]),
  },
]

function ReportsPage() {
  return (
    <div className="space-y-page">
      <PageHeader title="Báo cáo" />
      <div className="grid items-start gap-page lg:grid-cols-2">
        {groups.map(({ title, reports }) => (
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
