import { taxName } from '../../../lib/format'
import { Link, createFileRoute, linkOptions } from '@tanstack/react-router'

import { Card, CardHeader, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { usePermissions } from '../../../lib/auth/auth'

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
        about: 'Theo ngày, sản phẩm, danh mục, kênh bán, khu vực, khách hàng và nhân viên.',
      },
      {
        to: '/reports/returns',
        label: 'Hoàn và hủy',
        about: 'Bao nhiêu đơn bị hủy, không nhận, trả lại, vì sao, ở sản phẩm và khu vực nào.',
      },
      {
        to: '/reports/discounts',
        label: 'Hiệu quả khuyến mãi',
        about: 'Mỗi mã có bao nhiêu đơn, đã giảm bao nhiêu, mang về bao nhiêu doanh thu.',
      },
      {
        to: '/reports/customers',
        label: 'Khách mới và quay lại',
        about: 'Số khách và doanh thu của từng nhóm qua từng tháng.',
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
        get label() {
          return `${taxName()} và sổ doanh thu`
        },
        get about() {
          return `Doanh thu và ${taxName()} từng tháng, kèm từng chứng từ để đưa kế toán.`
        },
      },
    ]),
  },
  {
    title: 'Kho',
    needs: 'inventory.view',
    reports: linkOptions([
      {
        to: '/reports/stock',
        label: 'Xuất nhập tồn',
        about: 'Đầu kỳ, nhập, xuất, cuối kỳ của từng mặt hàng, từng địa điểm, và giá trị còn lại.',
      },
      {
        to: '/reports/stock-health',
        label: 'Hàng sắp hết và tồn lâu',
        about: 'Còn đủ bán mấy ngày, món nào lâu không ai mua, bao nhiêu vốn đang nằm trong kho.',
      },
    ]),
  },
] as const

function ReportsPage() {
  const can = usePermissions()
  const shown = groups.filter((group) => !('needs' in group) || can(group.needs))
  return (
    <div className="space-y-page">
      <PageHeader title="Báo cáo" />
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
